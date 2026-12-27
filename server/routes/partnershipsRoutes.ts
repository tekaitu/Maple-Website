import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import type {R2StorageClient} from '../services/r2Storage.ts';
import {isStaffRole, resolveSession} from '../services/accountRepo.ts';
import {
  approveProposalAndPrepareAgreement,
  createInvitation,
  createPartnershipNotification,
  ensurePartnershipsSeeded,
  getActiveWorkspaceData,
  getPartnerPortalPayload,
  getPartnershipSettings,
  getPartnershipsAdminOverview,
  listFormTemplates,
  listInvitations,
  listOrganizations,
  listOrgTypes,
  listProposalTemplates,
  listStaffPermissions,
  readPartnershipDocumentBinary,
  recordAgreementAcceptanceAndMaybeActivate,
  recordPartnershipAudit,
  rejectInvitationProposal,
  resolveInvitationByToken,
  resolvePartnershipStaffAccess,
  respondToNegotiation,
  revokeOrExtendInvitation,
  savePartnerFormSubmission,
  savePartnershipDocument,
  setStaffPermissions,
  submitPartnerProposalResponse,
  updateOrganization,
  updatePartnershipSettings,
  updateProposalAndVersion,
  upsertFormTemplate,
  upsertOrgType,
  upsertProposalTemplate,
  type ResolvedPartnershipAccess,
} from '../services/partnershipsRepo.ts';
import {SESSION_COOKIE_NAME, isOriginAllowed} from '../utils/cookies.ts';
import {createRateLimiter} from '../utils/rateLimit.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import {
  sanitizeSingleLine,
  sanitizeText,
  type DeliverableOwnerSide,
  type DeliverableStatus,
  type DocumentVisibility,
  type PartnershipFormField,
  type PartnershipLevel,
  type PartnershipOrgSize,
  type PartnershipPermission,
  type PartnershipProposalSection,
  type ProposalStatus,
  type SigningWorkflowMode,
} from '../../shared/partnerships.ts';

interface PartnershipAdminRequest extends AuthedRequest {
  partnershipAccess?: ResolvedPartnershipAccess;
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function applyPrivacyHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function extractPartnerToken(req: Request): string {
  const headerToken = req.header('X-Partnership-Token');
  if (headerToken && headerToken.trim()) return headerToken.trim();
  return '';
}

export function registerPartnershipsRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    r2Client?: R2StorageClient;
  },
): void {
  const {config, db, csrfMiddleware, r2Client} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const inviteRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 60,
    keyPrefix: 'mp-invite',
  });

  const uploadRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    keyPrefix: 'mp-upload',
  });

  const checkPartnerOrigin = (req: Request, res: Response, next: NextFunction): void => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim() && !isOriginAllowed(origin, req, config)) {
      res.status(403).json({error: 'Forbidden: cross-origin request rejected.'});
      return;
    }
    next();
  };

  const requirePartnershipStaff =
    (requiredPermission?: PartnershipPermission) =>
    async (req: PartnershipAdminRequest, res: Response, next: NextFunction): Promise<void> => {
      const account = req.mapleSession?.account;
      if (!account || !isStaffRole(account.role)) {
        res.status(403).json({error: 'Authorized Maple staff access is required.'});
        return;
      }
      try {
        await ensurePartnershipsSeeded(db);
        const access = await resolvePartnershipStaffAccess(db, config, account);
        req.partnershipAccess = access;
        if (!access.isOwner && access.permissions.size === 0) {
          res.status(403).json({
            error: 'Your account does not have Maple Partnerships Hub permissions assigned yet.',
            code: 'PARTNERSHIP_PERMISSION_DENIED',
          });
          return;
        }
        if (requiredPermission && !access.isOwner && !access.permissions.has(requiredPermission)) {
          res.status(403).json({
            error: `Missing required permission: ${requiredPermission}`,
            code: 'PARTNERSHIP_PERMISSION_DENIED',
          });
          return;
        }
        next();
      } catch (err) {
        console.error('[Maple Partnerships] RBAC check error:', err);
        res.status(500).json({error: 'Unable to verify partnership permissions.'});
      }
    };

  const resolvePartnerAuth = async (
    req: Request,
  ): Promise<
    | {ok: true; mode: 'invite_token'; invitation: Record<string, unknown>; organizationId: string; isMapleUser: boolean; actorName: string; actorUserId: string | null}
    | {ok: true; mode: 'session'; invitation: Record<string, unknown> | null; organizationId: string; isMapleUser: true; actorName: string; actorUserId: string}
    | {ok: false; status: number; code: string; error: string}
  > => {
    const token = extractPartnerToken(req);
    if (token) {
      const resolved = await resolveInvitationByToken(db, token, {
        trackView: false,
        requireUnexpired: false,
      });
      if (!resolved.ok) return resolved;
      // Allow expired/revoked reads ONLY when an active partnership already exists and we are querying workspace
      const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = rawCookie ? await resolveSession(db, rawCookie).catch(() => null) : null;
      return {
        ok: true,
        mode: 'invite_token',
        invitation: resolved.invitation,
        organizationId: String(resolved.invitation.organization_id),
        isMapleUser: Boolean(session?.account),
        actorName: session?.account?.handle ?? 'Partner Representative',
        actorUserId: session?.account?.id ?? null,
      };
    }

    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = rawCookie ? await resolveSession(db, rawCookie).catch(() => null) : null;
    if (!session?.account) {
      return {ok: false, status: 401, code: 'AUTH_REQUIRED', error: 'A valid partnership invitation link or linked account is required.'};
    }

    const org = await db.queryOne<Record<string, unknown>>(
      `SELECT id FROM maple_partnership_organizations WHERE linked_partner_user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [session.account.id],
    );
    if (!org) {
      return {ok: false, status: 403, code: 'NO_PARTNERSHIP', error: 'No partnership workspace is linked to this account.'};
    }
    return {
      ok: true,
      mode: 'session',
      invitation: null,
      organizationId: String(org.id),
      isMapleUser: true,
      actorName: session.account.handle,
      actorUserId: session.account.id,
    };
  };

  // All partnership APIs carry strict privacy & anti-indexing headers.
  app.use('/api/v1/partnerships', applyPrivacyHeaders);

  // ── 1. Private Partner Invitation Endpoints (Token-Protected) ──────────────
  app.get('/api/v1/partnerships/invite/:token', inviteRateLimit, async (req: Request, res: Response) => {
    try {
      await ensurePartnershipsSeeded(db);
      const token = paramStr(req.params.token);
      const resolved = await resolveInvitationByToken(db, token, {
        trackView: true,
        requireUnexpired: true,
      });
      if (!resolved.ok) {
        res.status(resolved.status).json({error: resolved.error, code: resolved.code});
        return;
      }
      const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = rawCookie ? await resolveSession(db, rawCookie).catch(() => null) : null;
      const payload = await getPartnerPortalPayload(db, resolved.invitation, {
        isAuthenticatedPartner: Boolean(session?.account),
      });
      res.json(payload);
    } catch (err) {
      console.error('[Maple Partnerships] Invite load error:', err);
      res.status(500).json({error: 'Unable to load partnership invitation.'});
    }
  });

  app.post('/api/v1/partnerships/invite/form', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const token = extractPartnerToken(req);
      const resolved = await resolveInvitationByToken(db, token, {trackView: false, requireUnexpired: true});
      if (!resolved.ok) {
        res.status(resolved.status).json({error: resolved.error, code: resolved.code});
        return;
      }
      const body = (req.body ?? {}) as {answers?: Record<string, unknown>; isDraft?: boolean; senderName?: string};
      const result = await savePartnerFormSubmission(
        db,
        resolved.invitation,
        body.answers && typeof body.answers === 'object' ? body.answers : {},
        Boolean(body.isDraft),
        sanitizeSingleLine(body.senderName || 'Partner Representative', 120),
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error, fieldErrors: result.fieldErrors});
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('[Maple Partnerships] Save form error:', err);
      res.status(500).json({error: 'Unable to save form response.'});
    }
  });

  app.post('/api/v1/partnerships/invite/respond', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const token = extractPartnerToken(req);
      const resolved = await resolveInvitationByToken(db, token, {trackView: false, requireUnexpired: true});
      if (!resolved.ok) {
        res.status(resolved.status).json({error: resolved.error, code: resolved.code});
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const response = body.response;
      if (
        response !== 'accept_for_review' &&
        response !== 'decline' &&
        response !== 'request_changes' &&
        response !== 'question'
      ) {
        res.status(400).json({error: 'Invalid response action.'});
        return;
      }
      const result = await submitPartnerProposalResponse(db, resolved.invitation, {
        response,
        note: typeof body.note === 'string' ? body.note : '',
        sectionKey: typeof body.sectionKey === 'string' ? body.sectionKey : undefined,
        subject: typeof body.subject === 'string' ? body.subject : undefined,
        senderName: typeof body.senderName === 'string' ? body.senderName : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('[Maple Partnerships] Partner respond error:', err);
      res.status(500).json({error: 'Unable to record your response.'});
    }
  });

  app.post('/api/v1/partnerships/invite/upload', uploadRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const token = extractPartnerToken(req);
      const resolved = await resolveInvitationByToken(db, token, {trackView: false, requireUnexpired: true});
      if (!resolved.ok) {
        res.status(resolved.status).json({error: resolved.error, code: resolved.code});
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await savePartnershipDocument(db, r2Client, {
        organizationId: String(resolved.invitation.organization_id),
        invitationId: String(resolved.invitation.id),
        title: typeof body.title === 'string' ? body.title : String(body.fileName ?? 'Attachment'),
        fileName: typeof body.fileName === 'string' ? body.fileName : 'attachment.bin',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        contentBase64: typeof body.contentBase64 === 'string' ? body.contentBase64 : '',
        visibility: 'shared',
        uploadedBySide: 'partner',
        uploadedByName: sanitizeSingleLine(body.senderName || 'Partner Representative', 120),
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('[Maple Partnerships] Partner upload error:', err);
      res.status(500).json({error: 'Unable to upload document.'});
    }
  });

  app.post('/api/v1/partnerships/invite/agreement/accept', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const token = extractPartnerToken(req);
      const resolved = await resolveInvitationByToken(db, token, {trackView: false, requireUnexpired: true});
      if (!resolved.ok) {
        res.status(resolved.status).json({error: resolved.error, code: resolved.code});
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await recordAgreementAcceptanceAndMaybeActivate(db, config, {
        agreementId: typeof body.agreementId === 'string' ? body.agreementId : '',
        partyRole: 'partner',
        signerName: typeof body.signerName === 'string' ? body.signerName : '',
        signerTitle: typeof body.signerTitle === 'string' ? body.signerTitle : '',
        signerEmail: typeof body.signerEmail === 'string' ? body.signerEmail : '',
        signatureMethod: body.signatureMethod === 'executed_document' ? 'executed_document' : 'formal_acceptance',
        acknowledgementText: typeof body.acknowledgementText === 'string' ? body.acknowledgementText : '',
        ip: req.ip || null,
        expectedOrganizationId: String(resolved.invitation.organization_id),
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('[Maple Partnerships] Partner agreement accept error:', err);
      res.status(500).json({error: 'Unable to record agreement acceptance.'});
    }
  });

  // ── 2. Active Partner Workspace Endpoints (Strict Org Isolation) ───────────
  app.get('/api/v1/partnerships/workspace', inviteRateLimit, async (req: Request, res: Response) => {
    try {
      const auth = await resolvePartnerAuth(req);
      if (!auth.ok) {
        res.status(auth.status).json({error: auth.error, code: auth.code});
        return;
      }
      const data = await getActiveWorkspaceData(db, auth.organizationId, {includeConfidential: false});
      if (!data || !data.activePartnership) {
        res.status(403).json({
          error: 'This partnership has not completed Maple approval and activation yet.',
          code: 'WORKSPACE_NOT_ACTIVE',
        });
        return;
      }
      res.json(data);
    } catch (err) {
      console.error('[Maple Partnerships] Workspace fetch error:', err);
      res.status(500).json({error: 'Unable to load partner workspace.'});
    }
  });

  app.post('/api/v1/partnerships/workspace/deliverables/:id/status', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const auth = await resolvePartnerAuth(req);
      if (!auth.ok) {
        res.status(auth.status).json({error: auth.error, code: auth.code});
        return;
      }
      const id = paramStr(req.params.id);
      const deliv = await db.queryOne<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_deliverables WHERE id = $1 AND organization_id = $2`,
        [id, auth.organizationId],
      );
      if (!deliv) {
        res.status(404).json({error: 'Deliverable not found.'});
        return;
      }
      if (deliv.owner_side === 'maple') {
        res.status(403).json({error: 'Only Maple representatives can update Maple-owned deliverables.'});
        return;
      }
      const body = (req.body ?? {}) as {status?: string; completionNote?: string};
      const nextStatus: DeliverableStatus =
        body.status === 'in_progress' || body.status === 'submitted' || body.status === 'pending' || body.status === 'blocked'
          ? body.status
          : 'submitted';
      const now = new Date().toISOString();
      await db.execute(
        `UPDATE maple_partnership_deliverables SET status = $1, completion_note = $2, updated_at = $3 WHERE id = $4 AND organization_id = $5`,
        [nextStatus, sanitizeText(body.completionNote ?? '', 1000) || null, now, id, auth.organizationId],
      );
      await recordPartnershipAudit(db, {
        organizationId: auth.organizationId,
        actorSide: 'partner',
        actorUserId: auth.actorUserId,
        actorName: auth.actorName,
        action: 'deliverable_partner_updated',
        targetType: 'deliverable',
        targetId: id,
        summary: `Partner updated deliverable "${String(deliv.title)}" to ${nextStatus}.`,
      });
      res.json({ok: true, status: nextStatus});
    } catch (err) {
      console.error('[Maple Partnerships] Partner deliverable update error:', err);
      res.status(500).json({error: 'Unable to update deliverable.'});
    }
  });

  app.post('/api/v1/partnerships/workspace/messages', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const auth = await resolvePartnerAuth(req);
      if (!auth.ok) {
        res.status(auth.status).json({error: auth.error, code: auth.code});
        return;
      }
      const body = sanitizeText((req.body as {body?: unknown})?.body, 3000);
      if (!body) {
        res.status(400).json({error: 'Message text is required.'});
        return;
      }
      const active = await db.queryOne<{id: string}>(
        `SELECT id FROM maple_partnership_active WHERE organization_id = $1`,
        [auth.organizationId],
      );
      if (!active) {
        res.status(403).json({error: 'Workspace is not active.'});
        return;
      }
      const id = makeId('mp_msg');
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_partnership_messages
         (id, organization_id, active_partnership_id, sender_side, sender_user_id, sender_name, body, is_read_by_maple, is_read_by_partner, created_at)
         VALUES ($1, $2, $3, 'partner', $4, $5, $6, 0, 1, $7)`,
        [id, auth.organizationId, active.id, auth.actorUserId, auth.actorName, body, now],
      );
      await createPartnershipNotification(db, {
        organizationId: auth.organizationId,
        recipientSide: 'maple',
        title: 'New partner workspace message',
        body: body.slice(0, 140),
        linkPath: '/partnerships/admin/messages',
      });
      res.status(201).json({ok: true, id, createdAtIso: now});
    } catch (err) {
      console.error('[Maple Partnerships] Workspace message error:', err);
      res.status(500).json({error: 'Unable to send message.'});
    }
  });

  app.post('/api/v1/partnerships/workspace/support', inviteRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const auth = await resolvePartnerAuth(req);
      if (!auth.ok) {
        res.status(auth.status).json({error: auth.error, code: auth.code});
        return;
      }
      const payload = (req.body ?? {}) as {subject?: string; category?: string; body?: string};
      const subject = sanitizeSingleLine(payload.subject, 160);
      const body = sanitizeText(payload.body, 3000);
      if (!subject || !body) {
        res.status(400).json({error: 'Subject and details are required.'});
        return;
      }
      const active = await db.queryOne<{id: string}>(
        `SELECT id FROM maple_partnership_active WHERE organization_id = $1`,
        [auth.organizationId],
      );
      if (!active) {
        res.status(403).json({error: 'Workspace is not active.'});
        return;
      }
      const id = makeId('mp_sup');
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_partnership_support_requests
         (id, organization_id, active_partnership_id, subject, category, body, status, created_by_name, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8, $8)`,
        [id, auth.organizationId, active.id, subject, sanitizeSingleLine(payload.category || 'general', 60), body, auth.actorName, now],
      );
      await recordPartnershipAudit(db, {
        organizationId: auth.organizationId,
        actorSide: 'partner',
        actorUserId: auth.actorUserId,
        actorName: auth.actorName,
        action: 'support_request_created',
        targetType: 'support_request',
        targetId: id,
        summary: `Partner opened support request: "${subject}".`,
      });
      res.status(201).json({ok: true, id, createdAtIso: now});
    } catch (err) {
      console.error('[Maple Partnerships] Workspace support error:', err);
      res.status(500).json({error: 'Unable to submit support request.'});
    }
  });

  app.post('/api/v1/partnerships/workspace/documents', uploadRateLimit, checkPartnerOrigin, async (req: Request, res: Response) => {
    try {
      const auth = await resolvePartnerAuth(req);
      if (!auth.ok) {
        res.status(auth.status).json({error: auth.error, code: auth.code});
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await savePartnershipDocument(db, r2Client, {
        organizationId: auth.organizationId,
        title: typeof body.title === 'string' ? body.title : String(body.fileName ?? 'Document'),
        fileName: typeof body.fileName === 'string' ? body.fileName : 'document.bin',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        contentBase64: typeof body.contentBase64 === 'string' ? body.contentBase64 : '',
        visibility: 'shared',
        uploadedBySide: 'partner',
        uploadedByUserId: auth.actorUserId,
        uploadedByName: auth.actorName,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('[Maple Partnerships] Workspace upload error:', err);
      res.status(500).json({error: 'Unable to upload document.'});
    }
  });

  app.get('/api/v1/partnerships/documents/:docId/download', inviteRateLimit, async (req: Request, res: Response) => {
    try {
      const docId = paramStr(req.params.docId);
      const doc = await readPartnershipDocumentBinary(db, r2Client, docId);
      if (!doc) {
        res.status(404).json({error: 'Document not found.'});
        return;
      }

      // Check admin session first
      const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = rawCookie ? await resolveSession(db, rawCookie).catch(() => null) : null;
      let authorized = false;

      if (session?.account && isStaffRole(session.account.role)) {
        const access = await resolvePartnershipStaffAccess(db, config, session.account);
        if (access.isOwner || access.permissions.has('partnerships.view')) {
          if (doc.visibility === 'shared' || access.isOwner || access.permissions.has('partnerships.documents.confidential')) {
            authorized = true;
          }
        }
      }

      if (!authorized) {
        const auth = await resolvePartnerAuth(req);
        if (auth.ok && auth.organizationId === doc.organizationId && doc.visibility === 'shared') {
          authorized = true;
        }
      }

      if (!authorized) {
        res.status(403).json({error: 'Forbidden: you are not authorized to access this document.'});
        return;
      }

      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${doc.fileName.replace(/"/g, '')}"`);
      res.send(doc.body);
    } catch (err) {
      console.error('[Maple Partnerships] Document download error:', err);
      res.status(500).json({error: 'Unable to download document.'});
    }
  });

  // ── 3. Admin Control Center Endpoints (Granular RBAC) ─────────────────────
  app.get(
    '/api/v1/partnerships/admin/me',
    requireSession,
    requirePartnershipStaff(),
    async (req: PartnershipAdminRequest, res: Response) => {
      const access = req.partnershipAccess!;
      res.json({
        userId: access.userId,
        handle: access.handle,
        isOwner: access.isOwner,
        permissions: Array.from(access.permissions),
      });
    },
  );

  app.get(
    '/api/v1/partnerships/admin/overview',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      try {
        const overview = await getPartnershipsAdminOverview(db);
        res.json(overview);
      } catch (err) {
        console.error('[Maple Partnerships] Overview error:', err);
        res.status(500).json({error: 'Unable to load partnerships overview.'});
      }
    },
  );

  app.get(
    '/api/v1/partnerships/admin/org-types',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const orgTypes = await listOrgTypes(db, true);
      res.json({orgTypes});
    },
  );

  app.post(
    '/api/v1/partnerships/admin/org-types',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.settings.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const result = await upsertOrgType(
        db,
        {
          id: typeof body.id === 'string' ? body.id : undefined,
          slug: typeof body.slug === 'string' ? body.slug : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          isEnabled: typeof body.isEnabled === 'boolean' ? body.isEnabled : undefined,
          sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
          defaultFormTemplateId:
            typeof body.defaultFormTemplateId === 'string' || body.defaultFormTemplateId === null
              ? body.defaultFormTemplateId
              : undefined,
          defaultProposalTemplateId:
            typeof body.defaultProposalTemplateId === 'string' || body.defaultProposalTemplateId === null
              ? body.defaultProposalTemplateId
              : undefined,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/organizations',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const organizations = await listOrganizations(db);
      res.json({organizations});
    },
  );

  app.patch(
    '/api/v1/partnerships/admin/organizations/:id',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.invitations.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const result = await updateOrganization(db, paramStr(req.params.id), (req.body ?? {}) as Record<string, unknown>, actor);
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/form-templates',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const templates = await listFormTemplates(db);
      res.json({templates});
    },
  );

  app.post(
    '/api/v1/partnerships/admin/form-templates',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.proposals.edit'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const result = await upsertFormTemplate(
        db,
        {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          orgTypes: Array.isArray(body.orgTypes) ? (body.orgTypes as string[]) : [],
          orgSizes: Array.isArray(body.orgSizes) ? (body.orgSizes as PartnershipOrgSize[]) : [],
          fields: Array.isArray(body.fields) ? (body.fields as PartnershipFormField[]) : [],
          isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/proposal-templates',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const templates = await listProposalTemplates(db);
      res.json({templates});
    },
  );

  app.post(
    '/api/v1/partnerships/admin/proposal-templates',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.proposals.edit'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const result = await upsertProposalTemplate(
        db,
        {
          id: typeof body.id === 'string' ? body.id : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          orgTypes: Array.isArray(body.orgTypes) ? (body.orgTypes as string[]) : [],
          orgSizes: Array.isArray(body.orgSizes) ? (body.orgSizes as PartnershipOrgSize[]) : [],
          sections: Array.isArray(body.sections) ? (body.sections as PartnershipProposalSection[]) : [],
          isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/invitations',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const invitations = await listInvitations(db);
      res.json({invitations});
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.invitations.create'),
    async (req: PartnershipAdminRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const actor = req.mapleSession!.account;
        const result = await createInvitation(
          db,
          {
            organizationName: typeof body.organizationName === 'string' ? body.organizationName : '',
            orgTypeSlug: typeof body.orgTypeSlug === 'string' ? body.orgTypeSlug : '',
            orgSize: body.orgSize as PartnershipOrgSize,
            partnershipLevel: body.partnershipLevel as PartnershipLevel,
            manualClassificationOverride: Boolean(body.manualClassificationOverride),
            overrideNote: typeof body.overrideNote === 'string' ? body.overrideNote : undefined,
            websiteUrl: typeof body.websiteUrl === 'string' ? body.websiteUrl : undefined,
            representativeName: typeof body.representativeName === 'string' ? body.representativeName : undefined,
            representativeTitle: typeof body.representativeTitle === 'string' ? body.representativeTitle : undefined,
            representativeEmail: typeof body.representativeEmail === 'string' ? body.representativeEmail : undefined,
            country: typeof body.country === 'string' ? body.country : undefined,
            summary: typeof body.summary === 'string' ? body.summary : undefined,
            formTemplateId: typeof body.formTemplateId === 'string' ? body.formTemplateId : undefined,
            proposalTemplateId: typeof body.proposalTemplateId === 'string' ? body.proposalTemplateId : undefined,
            proposalTitle: typeof body.proposalTitle === 'string' ? body.proposalTitle : undefined,
            proposalSubtitle: typeof body.proposalSubtitle === 'string' ? body.proposalSubtitle : undefined,
            customSections: Array.isArray(body.customSections) ? (body.customSections as PartnershipProposalSection[]) : undefined,
            mapleFirstTerms: body.mapleFirstTerms && typeof body.mapleFirstTerms === 'object' ? (body.mapleFirstTerms as Record<string, unknown>) : undefined,
            expiresInDays: typeof body.expiresInDays === 'number' ? body.expiresInDays : Number(body.expiresInDays ?? 14),
            requireIdentityVerification: Boolean(body.requireIdentityVerification),
          },
          actor,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json(result);
      } catch (err) {
        console.error('[Maple Partnerships] Create invitation error:', err);
        res.status(500).json({error: 'Unable to create partnership invitation.'});
      }
    },
  );

  app.get(
    '/api/v1/partnerships/admin/invitations/:id',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const invId = paramStr(req.params.id);
      const inv = await db.queryOne<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
        [invId],
      );
      if (!inv) {
        res.status(404).json({error: 'Invitation not found.'});
        return;
      }
      const payload = await getPartnerPortalPayload(db, inv, {isAuthenticatedPartner: true});
      res.json(payload);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations/:id/revoke',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.invitations.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const result = await revokeOrExtendInvitation(
        db,
        paramStr(req.params.id),
        {type: 'revoke', reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined},
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations/:id/extend',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.invitations.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const result = await revokeOrExtendInvitation(
        db,
        paramStr(req.params.id),
        {type: 'extend', addDays: Number(req.body?.addDays ?? 14)},
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations/:id/regenerate',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.invitations.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const result = await revokeOrExtendInvitation(db, paramStr(req.params.id), {type: 'regenerate'}, actor);
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations/:id/approve',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.approve'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await approveProposalAndPrepareAgreement(
        db,
        paramStr(req.params.id),
        {
          signingMode: body.signingMode as SigningWorkflowMode | undefined,
          effectiveDate: typeof body.effectiveDate === 'string' ? body.effectiveDate : undefined,
          renewalDate: typeof body.renewalDate === 'string' ? body.renewalDate : undefined,
          terminationNoticeDays:
            typeof body.terminationNoticeDays === 'number' ? body.terminationNoticeDays : undefined,
          additionalTerms: typeof body.additionalTerms === 'string' ? body.additionalTerms : undefined,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/invitations/:id/reject',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.approve'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const result = await rejectInvitationProposal(
        db,
        paramStr(req.params.id),
        typeof req.body?.reason === 'string' ? req.body.reason : '',
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/proposals',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT p.*, o.name AS organization_name, o.org_type_slug, o.org_size, i.reference_code, i.status AS invitation_status
         FROM maple_partnership_proposals p
         JOIN maple_partnership_organizations o ON o.id = p.organization_id
         JOIN maple_partnership_invitations i ON i.id = p.invitation_id
         ORDER BY p.updated_at DESC`,
      );
      res.json({
        proposals: rows.map((r) => ({
          id: String(r.id),
          invitationId: String(r.invitation_id),
          organizationId: String(r.organization_id),
          organizationName: String(r.organization_name),
          orgTypeSlug: String(r.org_type_slug),
          orgSize: String(r.org_size),
          referenceCode: String(r.reference_code),
          invitationStatus: String(r.invitation_status),
          title: String(r.title),
          subtitle: String(r.subtitle ?? ''),
          currentVersion: Number(r.current_version ?? 1),
          status: String(r.status),
          mapleFirstTerms: JSON.parse(String(r.maple_first_terms_json || '{}')),
          sections: JSON.parse(String(r.sections_json || '[]')),
          updatedAtIso: String(r.updated_at),
        })),
      });
    },
  );

  app.get(
    '/api/v1/partnerships/admin/proposals/:id/versions',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const versions = await db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_proposal_versions WHERE proposal_id = $1 ORDER BY version_number DESC`,
        [paramStr(req.params.id)],
      );
      res.json({
        versions: versions.map((v) => ({
          id: String(v.id),
          versionNumber: Number(v.version_number),
          title: String(v.title),
          sections: JSON.parse(String(v.sections_json || '[]')),
          mapleFirstTerms: JSON.parse(String(v.maple_first_terms_json || '{}')),
          changeSummary: String(v.change_summary ?? ''),
          authorSide: String(v.author_side),
          authorName: String(v.author_name),
          createdAtIso: String(v.created_at),
        })),
      });
    },
  );

  app.put(
    '/api/v1/partnerships/admin/proposals/:id',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.proposals.edit'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const result = await updateProposalAndVersion(
        db,
        paramStr(req.params.id),
        {
          title: typeof body.title === 'string' ? body.title : undefined,
          subtitle: typeof body.subtitle === 'string' ? body.subtitle : undefined,
          sections: Array.isArray(body.sections) ? (body.sections as PartnershipProposalSection[]) : [],
          mapleFirstTerms:
            body.mapleFirstTerms && typeof body.mapleFirstTerms === 'object'
              ? (body.mapleFirstTerms as Record<string, unknown>)
              : undefined,
          changeSummary: typeof body.changeSummary === 'string' ? body.changeSummary : '',
          status: typeof body.status === 'string' ? (body.status as ProposalStatus) : undefined,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/negotiations',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT n.*, o.name AS organization_name, i.reference_code
         FROM maple_partnership_negotiations n
         JOIN maple_partnership_organizations o ON o.id = n.organization_id
         JOIN maple_partnership_invitations i ON i.id = n.invitation_id
         ORDER BY n.created_at DESC`,
      );
      res.json({
        negotiations: rows.map((r) => ({
          id: String(r.id),
          invitationId: String(r.invitation_id),
          organizationId: String(r.organization_id),
          organizationName: String(r.organization_name),
          referenceCode: String(r.reference_code),
          proposalId: String(r.proposal_id),
          sectionKey: (r.section_key as string | null) ?? null,
          entryType: String(r.entry_type),
          senderSide: String(r.sender_side),
          senderName: String(r.sender_name),
          subject: String(r.subject ?? ''),
          body: String(r.body),
          resolutionStatus: String(r.resolution_status ?? 'open'),
          resolvedByHandle: (r.resolved_by_handle as string | null) ?? null,
          resolvedAtIso: (r.resolved_at as string | null) ?? null,
          createdAtIso: String(r.created_at),
        })),
      });
    },
  );

  app.post(
    '/api/v1/partnerships/admin/negotiations/respond',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.submissions.review'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const result = await respondToNegotiation(
        db,
        {
          invitationId: typeof body.invitationId === 'string' ? body.invitationId : '',
          negotiationId: typeof body.negotiationId === 'string' ? body.negotiationId : undefined,
          resolutionStatus:
            body.resolutionStatus === 'accepted' ||
            body.resolutionStatus === 'rejected' ||
            body.resolutionStatus === 'clarified'
              ? body.resolutionStatus
              : undefined,
          body: typeof body.body === 'string' ? body.body : '',
          subject: typeof body.subject === 'string' ? body.subject : undefined,
          sectionKey: typeof body.sectionKey === 'string' ? body.sectionKey : undefined,
        },
        actor,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.status(201).json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/agreements',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT a.*, o.name AS organization_name
         FROM maple_partnership_agreements a
         JOIN maple_partnership_organizations o ON o.id = a.organization_id
         ORDER BY a.updated_at DESC`,
      );
      const acceptances = await db.queryAll<Record<string, unknown>>(
        `SELECT id, agreement_id, party_role, signer_name, signer_title, signer_email, signature_method, agreement_version, accepted_at
         FROM maple_partnership_agreement_acceptances`,
      );
      const accByAgreement = new Map<string, Array<Record<string, unknown>>>();
      for (const acc of acceptances) {
        const key = String(acc.agreement_id);
        const list = accByAgreement.get(key) ?? [];
        list.push({
          id: String(acc.id),
          partyRole: String(acc.party_role),
          signerName: String(acc.signer_name),
          signerTitle: String(acc.signer_title),
          signerEmail: String(acc.signer_email),
          signatureMethod: String(acc.signature_method),
          agreementVersion: Number(acc.agreement_version),
          acceptedAtIso: String(acc.accepted_at),
        });
        accByAgreement.set(key, list);
      }
      res.json({
        agreements: rows.map((r) => ({
          id: String(r.id),
          referenceCode: String(r.reference_code),
          invitationId: String(r.invitation_id),
          organizationId: String(r.organization_id),
          organizationName: String(r.organization_name),
          proposalVersion: Number(r.proposal_version),
          title: String(r.title),
          termsBody: String(r.terms_body),
          signingMode: String(r.signing_mode),
          status: String(r.status),
          effectiveDate: (r.effective_date as string | null) ?? null,
          renewalDate: (r.renewal_date as string | null) ?? null,
          terminationNoticeDays: Number(r.termination_notice_days ?? 30),
          mapleApprovedByHandle: (r.maple_approved_by_handle as string | null) ?? null,
          completedAtIso: (r.completed_at as string | null) ?? null,
          acceptances: accByAgreement.get(String(r.id)) ?? [],
        })),
      });
    },
  );

  app.post(
    '/api/v1/partnerships/admin/agreements/:id/accept',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.agreements.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await recordAgreementAcceptanceAndMaybeActivate(db, config, {
        agreementId: paramStr(req.params.id),
        partyRole: 'maple',
        signerName: typeof body.signerName === 'string' && body.signerName.trim() ? body.signerName : actor.handle,
        signerTitle: typeof body.signerTitle === 'string' && body.signerTitle.trim() ? body.signerTitle : 'Authorized Maple Representative',
        signerEmail: typeof body.signerEmail === 'string' && body.signerEmail.trim() ? body.signerEmail : (actor.email ?? 'partnerships@mapleclient.net'),
        signatureMethod: body.signatureMethod === 'executed_document' ? 'executed_document' : 'formal_acceptance',
        acknowledgementText: typeof body.acknowledgementText === 'string' ? body.acknowledgementText : '',
        actorUserId: actor.id,
        ip: req.ip || null,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/active',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT ap.*, o.name AS organization_name, o.org_type_slug, o.org_size, a.reference_code AS agreement_ref
         FROM maple_partnership_active ap
         JOIN maple_partnership_organizations o ON o.id = ap.organization_id
         LEFT JOIN maple_partnership_agreements a ON a.id = ap.agreement_id
         ORDER BY ap.updated_at DESC`,
      );
      res.json({
        activePartnerships: rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          organizationName: String(r.organization_name),
          orgTypeSlug: String(r.org_type_slug),
          orgSize: String(r.org_size),
          agreementId: String(r.agreement_id),
          agreementRef: String(r.agreement_ref ?? ''),
          partnershipLevel: String(r.partnership_level),
          status: String(r.status),
          startDate: String(r.start_date),
          renewalDate: (r.renewal_date as string | null) ?? null,
          responsibleRepHandle: (r.responsible_rep_handle as string | null) ?? null,
          summary: String(r.summary ?? ''),
        })),
      });
    },
  );

  app.get(
    '/api/v1/partnerships/admin/organizations/:orgId/workspace',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const access = req.partnershipAccess!;
      const data = await getActiveWorkspaceData(db, paramStr(req.params.orgId), {
        includeConfidential: access.isOwner || access.permissions.has('partnerships.documents.confidential'),
      });
      if (!data) {
        res.status(404).json({error: 'Organization not found.'});
        return;
      }
      res.json(data);
    },
  );

  app.get(
    '/api/v1/partnerships/admin/deliverables',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT d.*, o.name AS organization_name
         FROM maple_partnership_deliverables d
         JOIN maple_partnership_organizations o ON o.id = d.organization_id
         ORDER BY d.due_date ASC, d.created_at DESC`,
      );
      res.json({
        deliverables: rows.map((d) => ({
          id: String(d.id),
          organizationId: String(d.organization_id),
          organizationName: String(d.organization_name),
          ownerSide: String(d.owner_side),
          title: String(d.title),
          description: String(d.description ?? ''),
          status: String(d.status),
          dueDate: (d.due_date as string | null) ?? null,
          completionNote: (d.completion_note as string | null) ?? null,
          completedAtIso: (d.completed_at as string | null) ?? null,
          createdAtIso: String(d.created_at),
        })),
      });
    },
  );

  app.post(
    '/api/v1/partnerships/admin/deliverables',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.active.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const organizationId = sanitizeSingleLine(body.organizationId, 80);
      const title = sanitizeSingleLine(body.title, 160);
      if (!organizationId || !title) {
        res.status(400).json({error: 'Organization and deliverable title are required.'});
        return;
      }
      const ownerSide: DeliverableOwnerSide =
        body.ownerSide === 'maple' || body.ownerSide === 'partner' || body.ownerSide === 'shared'
          ? body.ownerSide
          : 'partner';
      const active = await db.queryOne<{id: string}>(
        `SELECT id FROM maple_partnership_active WHERE organization_id = $1`,
        [organizationId],
      );
      const id = makeId('mp_del');
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_partnership_deliverables
         (id, organization_id, active_partnership_id, owner_side, title, description, status, due_date, created_by_handle, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $9)`,
        [
          id,
          organizationId,
          active?.id ?? null,
          ownerSide,
          title,
          sanitizeText(body.description ?? '', 1200),
          typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : null,
          actor.handle,
          now,
        ],
      );
      await recordPartnershipAudit(db, {
        organizationId,
        actorSide: 'maple',
        actorUserId: actor.id,
        actorName: actor.handle,
        action: 'deliverable_created',
        targetType: 'deliverable',
        targetId: id,
        summary: `Assigned ${ownerSide} deliverable: "${title}".`,
      });
      res.status(201).json({ok: true, id});
    },
  );

  app.patch(
    '/api/v1/partnerships/admin/deliverables/:id',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.active.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const id = paramStr(req.params.id);
      const actor = req.mapleSession!.account;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const status = body.status as DeliverableStatus;
      if (!['pending', 'in_progress', 'submitted', 'completed', 'blocked'].includes(status)) {
        res.status(400).json({error: 'Invalid deliverable status.'});
        return;
      }
      const now = new Date().toISOString();
      await db.execute(
        `UPDATE maple_partnership_deliverables SET
           status = $1,
           completion_note = COALESCE($2, completion_note),
           completed_at = CASE WHEN $1 = 'completed' THEN $3 ELSE completed_at END,
           completed_by_name = CASE WHEN $1 = 'completed' THEN $4 ELSE completed_by_name END,
           updated_at = $3
         WHERE id = $5`,
        [status, typeof body.completionNote === 'string' ? sanitizeText(body.completionNote, 1000) : null, now, actor.handle, id],
      );
      res.json({ok: true, status});
    },
  );

  app.get(
    '/api/v1/partnerships/admin/documents',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const canConfidential =
        req.partnershipAccess!.isOwner ||
        req.partnershipAccess!.permissions.has('partnerships.documents.confidential');
      const rows = await db.queryAll<Record<string, unknown>>(
        canConfidential
          ? `SELECT d.id, d.organization_id, o.name AS organization_name, d.title, d.file_name, d.mime_type, d.size_bytes, d.visibility, d.uploaded_by_side, d.uploaded_by_name, d.created_at
             FROM maple_partnership_documents d JOIN maple_partnership_organizations o ON o.id = d.organization_id ORDER BY d.created_at DESC`
          : `SELECT d.id, d.organization_id, o.name AS organization_name, d.title, d.file_name, d.mime_type, d.size_bytes, d.visibility, d.uploaded_by_side, d.uploaded_by_name, d.created_at
             FROM maple_partnership_documents d JOIN maple_partnership_organizations o ON o.id = d.organization_id WHERE d.visibility = 'shared' ORDER BY d.created_at DESC`,
      );
      res.json({
        documents: rows.map((d) => ({
          id: String(d.id),
          organizationId: String(d.organization_id),
          organizationName: String(d.organization_name),
          title: String(d.title),
          fileName: String(d.file_name),
          mimeType: String(d.mime_type),
          sizeBytes: Number(d.size_bytes ?? 0),
          visibility: String(d.visibility),
          uploadedBySide: String(d.uploaded_by_side),
          uploadedByName: String(d.uploaded_by_name),
          createdAtIso: String(d.created_at),
        })),
      });
    },
  );

  app.post(
    '/api/v1/partnerships/admin/documents',
    csrfMiddleware,
    uploadRateLimit,
    requireSession,
    requirePartnershipStaff('partnerships.active.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actor = req.mapleSession!.account;
      const visibility: DocumentVisibility =
        body.visibility === 'confidential' ? 'confidential' : 'shared';
      if (
        visibility === 'confidential' &&
        !req.partnershipAccess!.isOwner &&
        !req.partnershipAccess!.permissions.has('partnerships.documents.confidential')
      ) {
        res.status(403).json({error: 'Missing permission to upload confidential documents.'});
        return;
      }
      const result = await savePartnershipDocument(db, r2Client, {
        organizationId: sanitizeSingleLine(body.organizationId, 80),
        title: typeof body.title === 'string' ? body.title : String(body.fileName ?? 'Document'),
        fileName: typeof body.fileName === 'string' ? body.fileName : 'document.bin',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        contentBase64: typeof body.contentBase64 === 'string' ? body.contentBase64 : '',
        visibility,
        uploadedBySide: 'maple',
        uploadedByUserId: actor.id,
        uploadedByName: actor.handle,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.status(201).json(result);
    },
  );

  app.post(
    '/api/v1/partnerships/admin/updates',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.active.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const body = (req.body ?? {}) as {organizationId?: string; title?: string; body?: string; category?: string};
      const actor = req.mapleSession!.account;
      const organizationId = sanitizeSingleLine(body.organizationId, 80);
      const title = sanitizeSingleLine(body.title, 160);
      const text = sanitizeText(body.body, 3000);
      if (!organizationId || !title || !text) {
        res.status(400).json({error: 'Organization, title, and body are required.'});
        return;
      }
      const id = makeId('mp_upd');
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_partnership_updates (id, organization_id, title, body, category, author_user_id, author_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, organizationId, title, text, sanitizeSingleLine(body.category || 'update', 60), actor.id, actor.handle, now],
      );
      res.status(201).json({ok: true, id});
    },
  );

  app.get(
    '/api/v1/partnerships/admin/messages',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT m.*, o.name AS organization_name
         FROM maple_partnership_messages m
         JOIN maple_partnership_organizations o ON o.id = m.organization_id
         ORDER BY m.created_at DESC LIMIT 200`,
      );
      res.json({
        messages: rows.map((m) => ({
          id: String(m.id),
          organizationId: String(m.organization_id),
          organizationName: String(m.organization_name),
          senderSide: String(m.sender_side),
          senderName: String(m.sender_name),
          body: String(m.body),
          createdAtIso: String(m.created_at),
        })),
      });
    },
  );

  app.post(
    '/api/v1/partnerships/admin/messages',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.active.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const body = (req.body ?? {}) as {organizationId?: string; body?: string};
      const organizationId = sanitizeSingleLine(body.organizationId, 80);
      const text = sanitizeText(body.body, 3000);
      if (!organizationId || !text) {
        res.status(400).json({error: 'Organization and message text are required.'});
        return;
      }
      const id = makeId('mp_msg');
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_partnership_messages (id, organization_id, sender_side, sender_user_id, sender_name, body, is_read_by_maple, is_read_by_partner, created_at)
         VALUES ($1, $2, 'maple', $3, $4, $5, 1, 0, $6)`,
        [id, organizationId, actor.id, actor.handle, text, now],
      );
      res.status(201).json({ok: true, id, createdAtIso: now});
    },
  );

  app.get(
    '/api/v1/partnerships/admin/audit-logs',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT a.*, o.name AS organization_name
         FROM maple_partnership_audit_logs a
         LEFT JOIN maple_partnership_organizations o ON o.id = a.organization_id
         ORDER BY a.created_at DESC LIMIT 200`,
      );
      res.json({
        logs: rows.map((r) => ({
          id: String(r.id),
          organizationId: (r.organization_id as string | null) ?? null,
          organizationName: (r.organization_name as string | null) ?? null,
          actorSide: String(r.actor_side),
          actorName: String(r.actor_name),
          action: String(r.action),
          targetType: String(r.target_type),
          summary: String(r.summary),
          createdAtIso: String(r.created_at),
        })),
      });
    },
  );

  app.get(
    '/api/v1/partnerships/admin/settings',
    requireSession,
    requirePartnershipStaff('partnerships.view'),
    async (_req: PartnershipAdminRequest, res: Response) => {
      const [settings, permissions, orgTypes] = await Promise.all([
        getPartnershipSettings(db),
        listStaffPermissions(db),
        listOrgTypes(db, true),
      ]);
      res.json({settings, staffPermissions: permissions, orgTypes});
    },
  );

  app.put(
    '/api/v1/partnerships/admin/settings',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.settings.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const settings = await updatePartnershipSettings(db, (req.body ?? {}) as Record<string, unknown>, actor);
      res.json({settings});
    },
  );

  app.post(
    '/api/v1/partnerships/admin/permissions',
    csrfMiddleware,
    requireSession,
    requirePartnershipStaff('partnerships.settings.manage'),
    async (req: PartnershipAdminRequest, res: Response) => {
      const actor = req.mapleSession!.account;
      const body = (req.body ?? {}) as {userId?: string; permissions?: string[]; isOwner?: boolean};
      const result = await setStaffPermissions(db, {
        targetUserId: typeof body.userId === 'string' ? body.userId : '',
        permissions: Array.isArray(body.permissions) ? body.permissions : [],
        isOwner: Boolean(body.isOwner),
        actorUserId: actor.id,
        actorHandle: actor.handle,
      });
      if (!result.ok) {
        res.status(result.status).json({error: result.error});
        return;
      }
      res.json(result);
    },
  );
}
