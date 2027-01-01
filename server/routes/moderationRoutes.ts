import crypto from 'node:crypto';
import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';
import {
  buildIncidentActionComponents,
  buildIncidentEmbed,
  isValidDiscordSnowflake,
  type IncidentActionKey,
  type ModerationPermission,
  type ModerationRoleKey,
} from '../../shared/moderation.ts';
import {
  addModerationCaseNote,
  createAnnouncement,
  createAppeal,
  createChannelRestriction,
  createFilterRule,
  createMemberReport,
  createModerationCase,
  createSuggestion,
  deleteAnnouncement,
  deleteFilterRule,
  getMemberReportById,
  getMemberReportEvidenceRecord,
  getMemberReportPunishmentPrefill,
  getModerationAnalytics,
  getModerationCaseDetail,
  getModerationConfig,
  getRolePermissionsMatrix,
  liftChannelRestriction,
  listAnnouncements,
  listAppeals,
  listAutoRoleLogs,
  listChannelRestrictions,
  listConfigAuditLogs,
  listEscalationPolicies,
  listFilterRules,
  listMemberReports,
  listModerationCases,
  listSuggestions,
  markMemberReportNotViolation,
  recordAutoRoleLog,
  resolveEffectiveGuildId,
  resolveModerationActorContext,
  reviewAppeal,
  setModerationRaidState,
  testFilterRulesAgainstGuild,
  updateEscalationPolicy,
  updateFilterRule,
  updateMemberReport,
  updateModerationCaseOptimistic,
  updateModerationConfig,
  updateRolePermissionsMatrix,
  updateSuggestionStatus,
  type ModerationActorContext,
} from '../services/moderationRepo.ts';
import {
  executeIncidentButtonAction,
  processDiscordMemberJoinEvent,
  processDiscordMemberLeaveEvent,
  processDiscordMessageEvent,
  reverseModerationCaseAction,
} from '../services/moderationEngine.ts';
import {
  setChannelSlowmode,
  validateAutoRolesAgainstGuild,
} from '../services/moderationDiscord.ts';
import {registerDiscordModerationCommands} from '../services/discordBot.ts';

interface ModAuthedRequest extends AuthedRequest {
  modActor?: ModerationActorContext;
  modGuildId?: string;
}

function verifyBotBearerSecret(req: Request, secret: string | null | undefined): boolean {
  if (!secret || !secret.trim()) return false;
  const auth = req.header('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice('Bearer '.length).trim();
  if (!token) return false;
  const a = crypto.createHash('sha256').update(token).digest();
  const b = crypto.createHash('sha256').update(secret.trim()).digest();
  return crypto.timingSafeEqual(a, b);
}

export function registerModerationRoutes(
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

function paramStr(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) return raw[0] ?? '';
  return raw ?? '';
}

  const requireModPerm = (permission: ModerationPermission) => {
    return async (req: ModAuthedRequest, res: Response, next: NextFunction) => {
      try {
        const account = req.mapleSession?.account;
        if (!account) {
          res.status(401).json({error: 'Authentication required.', code: 'UNAUTHORIZED'});
          return;
        }
        const actor = await resolveModerationActorContext(db, config, account);
        if (!actor) {
          res.status(403).json({error: 'Staff moderation access required.', code: 'FORBIDDEN'});
          return;
        }
        if (!actor.permissions.has(permission)) {
          res.status(403).json({
            error: `Your moderation role (${actor.roleKey}) lacks "${permission}".`,
            code: 'PERMISSION_DENIED',
          });
          return;
        }
        req.modActor = actor;
        req.modGuildId = resolveEffectiveGuildId(
          config,
          typeof req.query.guildId === 'string' ? req.query.guildId : undefined,
        );
        next();
      } catch (err) {
        console.error('Moderation RBAC middleware error:', err);
        res.status(500).json({error: 'Unable to verify moderation permissions.'});
      }
    };
  };

  const requireBotSecret = (req: Request, res: Response, next: NextFunction) => {
    if (!verifyBotBearerSecret(req, config.discord.botSecret)) {
      res.status(401).json({error: 'Invalid Discord bot authorization secret.'});
      return;
    }
    next();
  };

  // ---------- Staff Dashboard Routes ----------

  app.get(
    '/api/v1/staff/moderation/overview',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const guildId = req.modGuildId!;
        const actor = req.modActor!;
        const [modConfig, analytics, recentCases, reports, appeals, suggestions, autoRoleLogs] =
          await Promise.all([
            getModerationConfig(db, guildId),
            getModerationAnalytics(db, guildId, '7d'),
            listModerationCases(
              db,
              guildId,
              {limit: 8},
              {redactPii: !actor.permissions.has('mod.view_member_pii')},
            ),
            listMemberReports(db, guildId),
            listAppeals(db, guildId),
            listSuggestions(db, guildId),
            listAutoRoleLogs(db, guildId, 10),
          ]);

        res.json({
          guildId,
          actor: {
            userId: actor.userId,
            handle: actor.handle,
            roleKey: actor.roleKey,
            discordUserId: actor.discordUserId,
            isOwner: actor.isOwner,
            permissions: Array.from(actor.permissions),
          },
          botStatus: {
            botTokenConfigured: Boolean(config.discord.botToken),
            publicKeyConfigured: Boolean(config.discord.publicKey),
            botSecretConfigured: Boolean(config.discord.botSecret),
            guildIdConfigured: Boolean(config.discord.guildId),
            testGuildIdConfigured: Boolean(config.discord.testGuildId),
            moderationDryRun: Boolean(config.discord.moderationDryRun),
            interactionsConfigured: Boolean(config.discord.botInteractionsConfigured),
          },
          config: modConfig,
          analytics7d: analytics,
          recentCases: recentCases.cases,
          queueCounts: {
            openCases: analytics.totals.openCases,
            escalatedCases: analytics.totals.escalatedCases,
            openReports: reports.filter((r) => r.status === 'open').length,
            pendingAppeals: appeals.filter((a) => a.status === 'pending').length,
            pendingSuggestions: suggestions.filter((s) => s.status === 'pending').length,
            autoRoleFailures: autoRoleLogs.filter((l) => l.status === 'failed').length,
          },
        });
      } catch (err) {
        console.error('Moderation overview error:', err);
        res.status(500).json({error: 'Failed to load moderation overview.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/moderation/config',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const modConfig = await getModerationConfig(db, req.modGuildId!);
        res.json({config: modConfig});
      } catch (err) {
        console.error('Get moderation config error:', err);
        res.status(500).json({error: 'Failed to load moderation configuration.'});
      }
    },
  );

  app.put(
    '/api/v1/staff/moderation/config',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_modules'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const actor = req.modActor!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (body.autoRole !== undefined && !actor.permissions.has('mod.manage_autorole')) {
          res.status(403).json({error: 'Missing mod.manage_autorole permission.'});
          return;
        }
        if (body.workflows !== undefined && !actor.permissions.has('mod.manage_workflows')) {
          res.status(403).json({error: 'Missing mod.manage_workflows permission.'});
          return;
        }
        const updated = await updateModerationConfig(
          db,
          req.modGuildId!,
          {
            modules: body.modules as Record<string, boolean> | undefined,
            autoRole: body.autoRole as never,
            spam: body.spam as never,
            links: body.links as never,
            antiRaid: body.antiRaid as never,
            mentions: body.mentions as never,
            accountProtection: body.accountProtection as never,
            workflows: body.workflows as never,
          },
          {userId: actor.userId, handle: actor.handle},
          typeof body.changeSummary === 'string' ? body.changeSummary : undefined,
        );
        res.json({config: updated});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Invalid moderation config.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/moderation/raid-mode',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.toggle_raid_mode'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {active?: boolean; durationMinutes?: number; reason?: string};
        const active = Boolean(body.active);
        const duration = Math.max(1, Math.min(1440, Math.round(Number(body.durationMinutes ?? 15))));
        const now = new Date();
        const updated = await setModerationRaidState(
          db,
          req.modGuildId!,
          {
            active,
            activatedAtIso: active ? now.toISOString() : null,
            expiresAtIso: active ? new Date(now.getTime() + duration * 60000).toISOString() : null,
            reason: body.reason?.trim() || (active ? 'Manual staff raid protection enabled.' : 'Manually cleared by staff.'),
            activatedBy: req.modActor!.handle,
            joinsDetected: 0,
          },
          {userId: req.modActor!.userId, handle: req.modActor!.handle},
        );
        res.json({config: updated});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to toggle raid mode.'});
      }
    },
  );

  // Permissions matrix
  app.get(
    '/api/v1/staff/moderation/permissions',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (_req: ModAuthedRequest, res: Response) => {
      const matrix = await getRolePermissionsMatrix(db);
      res.json({matrix});
    },
  );

  app.put(
    '/api/v1/staff/moderation/permissions',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_permissions'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {matrix?: Partial<Record<ModerationRoleKey, ModerationPermission[]>>};
        const matrix = await updateRolePermissionsMatrix(db, req.modGuildId!, body.matrix ?? {}, req.modActor!);
        res.json({matrix});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to update permissions.'});
      }
    },
  );

  // Word & Phrase Filters
  app.get(
    '/api/v1/staff/moderation/filters',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rules = await listFilterRules(db, req.modGuildId!, category);
      res.json({rules});
    },
  );

  app.post(
    '/api/v1/staff/moderation/filters',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_filters'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const rule = await createFilterRule(db, req.modGuildId!, req.body ?? {}, req.modActor!);
        res.status(201).json({rule});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create filter rule.'});
      }
    },
  );

  app.put(
    '/api/v1/staff/moderation/filters/:ruleId',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_filters'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const rule = await updateFilterRule(db, req.modGuildId!, paramStr(req.params.ruleId), req.body ?? {}, req.modActor!);
        if (!rule) {
          res.status(404).json({error: 'Filter rule not found.'});
          return;
        }
        res.json({rule});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to update filter rule.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/moderation/filters/:ruleId',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_filters'),
    async (req: ModAuthedRequest, res: Response) => {
      const deleted = await deleteFilterRule(db, req.modGuildId!, paramStr(req.params.ruleId), req.modActor!);
      if (!deleted) {
        res.status(404).json({error: 'Filter rule not found.'});
        return;
      }
      res.json({ok: true});
    },
  );

  app.post(
    '/api/v1/staff/moderation/filters/test',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.test_filters'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {content?: string; channelId?: string; memberRoleIds?: string[]};
        const result = await testFilterRulesAgainstGuild(db, req.modGuildId!, {
          content: String(body.content ?? ''),
          channelId: body.channelId ?? null,
          memberRoleIds: Array.isArray(body.memberRoleIds) ? body.memberRoleIds : [],
        });
        res.json({result});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Filter test failed.'});
      }
    },
  );

  // Escalation Policies
  app.get(
    '/api/v1/staff/moderation/escalations',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      const policies = await listEscalationPolicies(db, req.modGuildId!);
      res.json({policies});
    },
  );

  app.put(
    '/api/v1/staff/moderation/escalations/:category',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_escalations'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const policy = await updateEscalationPolicy(
          db,
          req.modGuildId!,
          paramStr(req.params.category),
          req.body ?? {},
          req.modActor!,
        );
        if (!policy) {
          res.status(404).json({error: 'Escalation policy not found.'});
          return;
        }
        res.json({policy});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Invalid escalation policy.'});
      }
    },
  );

  // Cases
  app.get(
    '/api/v1/staff/moderation/cases',
    requireSession,
    requireModPerm('mod.view_cases'),
    async (req: ModAuthedRequest, res: Response) => {
      const result = await listModerationCases(
        db,
        req.modGuildId!,
        {
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          memberId: typeof req.query.memberId === 'string' ? req.query.memberId : undefined,
          category: typeof req.query.category === 'string' ? req.query.category : undefined,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          action: typeof req.query.action === 'string' ? req.query.action : undefined,
          source: typeof req.query.source === 'string' ? req.query.source : undefined,
          limit: req.query.limit ? Number(req.query.limit) : 50,
          offset: req.query.offset ? Number(req.query.offset) : 0,
        },
        {redactPii: !req.modActor!.permissions.has('mod.view_member_pii')},
      );
      res.json(result);
    },
  );

  app.get(
    '/api/v1/staff/moderation/cases/:caseId',
    requireSession,
    requireModPerm('mod.view_cases'),
    async (req: ModAuthedRequest, res: Response) => {
      const detail = await getModerationCaseDetail(db, req.modGuildId!, paramStr(req.params.caseId), {
        redactPii: !req.modActor!.permissions.has('mod.view_member_pii'),
      });
      if (!detail) {
        res.status(404).json({error: 'Moderation case not found.'});
        return;
      }
      res.json({
        ...detail,
        embedPreview: buildIncidentEmbed(detail.caseRecord),
        actionComponents: buildIncidentActionComponents(detail.caseRecord.id, detail.caseRecord.status),
      });
    },
  );

  app.post(
    '/api/v1/staff/moderation/cases',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.action_warn'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const memberId = String(body.memberId ?? '').trim();
        if (!isValidDiscordSnowflake(memberId)) {
          res.status(400).json({error: 'A valid Discord member snowflake ID is required.'});
          return;
        }
        const reason = String(body.reason ?? '').trim();
        if (reason.length < 3) {
          res.status(400).json({error: 'A moderation reason is required.'});
          return;
        }
        const {caseRecord} = await createModerationCase(db, {
          guildId: req.modGuildId!,
          memberId,
          memberUsername: String(body.memberUsername || `user_${memberId.slice(-4)}`),
          memberDisplayName: String(body.memberDisplayName || body.memberUsername || `user_${memberId.slice(-4)}`),
          channelId: typeof body.channelId === 'string' && isValidDiscordSnowflake(body.channelId) ? body.channelId : null,
          channelName: typeof body.channelName === 'string' ? body.channelName : null,
          category: String(body.category || 'custom_rules'),
          actionTaken: String(body.actionTaken || 'warning'),
          actionsPerformed: [String(body.actionTaken || 'Manual warning recorded')],
          originalMessage: typeof body.originalMessage === 'string' ? body.originalMessage : null,
          reason,
          source: 'manual',
          moderatorUserId: req.modActor!.userId,
          moderatorDiscordId: req.modActor!.discordUserId,
          moderatorHandle: req.modActor!.handle,
          status: 'open',
        });
        res.status(201).json({
          caseRecord,
          embedPreview: buildIncidentEmbed(caseRecord),
        });
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create case.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/moderation/cases/:caseId/notes',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.add_notes'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const detail = await getModerationCaseDetail(db, req.modGuildId!, paramStr(req.params.caseId));
        if (!detail) {
          res.status(404).json({error: 'Case not found.'});
          return;
        }
        const note = await addModerationCaseNote(db, {
          caseId: detail.caseRecord.id,
          authorUserId: req.modActor!.userId,
          authorHandle: req.modActor!.handle,
          noteType: 'note',
          content: String(req.body?.content ?? ''),
        });
        res.status(201).json({note});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to add note.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/moderation/cases/:caseId/action',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.view_cases'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          action?: IncidentActionKey;
          customTimeoutMinutes?: number;
          note?: string;
          idempotencyKey?: string;
          skipDiscord?: boolean;
        };
        if (!body.action) {
          res.status(400).json({error: 'Action key is required.'});
          return;
        }
        const result = await executeIncidentButtonAction({
          config,
          db,
          guildId: req.modGuildId!,
          caseId: paramStr(req.params.caseId),
          action: body.action,
          actor: req.modActor!,
          customTimeoutMinutes: body.customTimeoutMinutes,
          note: body.note,
          idempotencyKey: body.idempotencyKey,
          skipDiscord: body.skipDiscord,
          fetchImpl,
        });
        const statusCode =
          result.ok
            ? 200
            : result.code === 'PERMISSION_DENIED' || result.code === 'SELF_ACTION_BLOCKED'
              ? 403
              : result.code === 'NOT_FOUND'
                ? 404
                : result.code === 'DUPLICATE' || result.code === 'CONFLICT' || result.code === 'ALREADY_CLOSED'
                  ? 409
                  : 502;
        res.status(statusCode).json(result);
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Action failed.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/moderation/cases/:caseId/resolve',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.resolve_cases'),
    async (req: ModAuthedRequest, res: Response) => {
      const detail = await getModerationCaseDetail(db, req.modGuildId!, paramStr(req.params.caseId));
      if (!detail) {
        res.status(404).json({error: 'Case not found.'});
        return;
      }
      const updated = await updateModerationCaseOptimistic(db, {
        caseId: detail.caseRecord.id,
        expectedVersion: detail.caseRecord.version,
        status: 'resolved',
        resolvedAtIso: new Date().toISOString(),
        resolvedByHandle: req.modActor!.handle,
      });
      if (!updated) {
        res.status(409).json({error: 'Case updated concurrently; refresh and try again.'});
        return;
      }
      await addModerationCaseNote(db, {
        caseId: updated.id,
        authorUserId: req.modActor!.userId,
        authorHandle: req.modActor!.handle,
        noteType: 'status_change',
        content: `Marked resolved${req.body?.note ? `: ${String(req.body.note).slice(0, 400)}` : ''}`,
      });
      res.json({caseRecord: updated});
    },
  );

  app.post(
    '/api/v1/staff/moderation/cases/:caseId/reverse',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.action_reverse'),
    async (req: ModAuthedRequest, res: Response) => {
      const result = await reverseModerationCaseAction({
        config,
        db,
        guildId: req.modGuildId!,
        caseId: paramStr(req.params.caseId),
        actor: req.modActor!,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        fetchImpl,
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    },
  );

  // Simulator (dry-run incident embed generator)
  app.post(
    '/api/v1/staff/moderation/simulate-incident',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.test_filters'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          content?: string;
          channelId?: string;
          channelName?: string;
          memberId?: string;
          memberUsername?: string;
        };
        const result = await processDiscordMessageEvent({
          config,
          db,
          event: {
            guildId: req.modGuildId!,
            channelId: body.channelId && isValidDiscordSnowflake(body.channelId) ? body.channelId : '100000000000000001',
            channelName: body.channelName || 'general',
            memberId: body.memberId && isValidDiscordSnowflake(body.memberId) ? body.memberId : '200000000000000002',
            memberUsername: body.memberUsername || 'sample_player',
            memberDisplayName: body.memberUsername || 'Sample Player',
            content: String(body.content ?? 'Claim fr33 n1tr0 at http://bit.ly/demo-test'),
            dryRun: true,
          },
          fetchImpl,
        });
        res.json({result});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Simulation failed.'});
      }
    },
  );

  // Analytics & Audit Logs
  app.get(
    '/api/v1/staff/moderation/analytics',
    requireSession,
    requireModPerm('mod.view_analytics'),
    async (req: ModAuthedRequest, res: Response) => {
      const r = typeof req.query.range === 'string' ? req.query.range : '30d';
      const range: '7d' | '30d' | '90d' | 'all' =
        r === '7d' || r === '30d' || r === '90d' || r === 'all' ? r : '30d';
      const analytics = await getModerationAnalytics(db, req.modGuildId!, range);
      res.json({analytics});
    },
  );

  app.get(
    '/api/v1/staff/moderation/audit-logs',
    requireSession,
    requireModPerm('mod.view_audit_logs'),
    async (req: ModAuthedRequest, res: Response) => {
      const logs = await listConfigAuditLogs(db, req.modGuildId!, 100);
      res.json({logs});
    },
  );

  // Auto-role validation & logs
  app.get(
    '/api/v1/staff/moderation/autorole-logs',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      const logs = await listAutoRoleLogs(db, req.modGuildId!, 50);
      res.json({logs});
    },
  );

  app.post(
    '/api/v1/staff/moderation/autorole/validate',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_autorole'),
    async (req: ModAuthedRequest, res: Response) => {
      const modConfig = await getModerationConfig(db, req.modGuildId!);
      const bodyRoleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds : [];
      const roleIds =
        bodyRoleIds.length > 0
          ? bodyRoleIds.map(String)
          : [modConfig.autoRole.defaultRoleId, ...modConfig.autoRole.secondaryRoleIds].filter(Boolean);
      const validation = await validateAutoRolesAgainstGuild({
        config,
        guildId: req.modGuildId!,
        roleIds,
        fetchImpl,
      });
      res.json({validation});
    },
  );

  // Workflows: Suggestions, Reports, Appeals, Announcements, Restrictions
  app.get(
    '/api/v1/staff/moderation/workflows',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      const guildId = req.modGuildId!;
      const [suggestions, reports, appeals, announcements, restrictions] = await Promise.all([
        listSuggestions(db, guildId),
        listMemberReports(db, guildId),
        listAppeals(db, guildId),
        listAnnouncements(db, guildId),
        listChannelRestrictions(db, guildId),
      ]);
      res.json({suggestions, reports, appeals, announcements, restrictions});
    },
  );

  app.patch(
    '/api/v1/staff/moderation/suggestions/:id',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_suggestions'),
    async (req: ModAuthedRequest, res: Response) => {
      const updated = await updateSuggestionStatus(
        db,
        req.modGuildId!,
        paramStr(req.params.id),
        {status: String(req.body?.status ?? 'under_review'), staffResponse: req.body?.staffResponse},
        req.modActor!,
      );
      if (!updated) {
        res.status(404).json({error: 'Suggestion not found.'});
        return;
      }
      res.json({suggestion: updated});
    },
  );

  app.get(
    '/api/v1/staff/moderation/reports/:id/evidence/image',
    requireSession,
    requireModPerm('mod.view_dashboard'),
    async (req: ModAuthedRequest, res: Response) => {
      const record = await getMemberReportEvidenceRecord(db, req.modGuildId!, paramStr(req.params.id));
      if (!record || !record.imageBase64 || !record.imageMime) {
        res.status(404).json({error: 'Evidence image not found.'});
        return;
      }
      const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
      if (!allowedMimes.has(record.imageMime)) {
        res.status(415).json({error: 'Unsupported evidence image format.'});
        return;
      }
      const buf = Buffer.from(record.imageBase64, 'base64');
      const safeName = (record.imageName ?? 'discord-evidence.png').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', record.imageMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.status(200).send(buf);
    },
  );

  app.get(
    '/api/v1/staff/moderation/reports/:id/punishment-prefill',
    requireSession,
    requireModPerm('mod.manage_reports'),
    async (req: ModAuthedRequest, res: Response) => {
      const result = await getMemberReportPunishmentPrefill(db, req.modGuildId!, paramStr(req.params.id));
      if (!result.ok) {
        res.status(result.status).json({error: result.error, code: result.code});
        return;
      }
      res.json({prefill: result.prefill});
    },
  );

  app.post(
    '/api/v1/staff/moderation/reports/:id/not-violation',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_reports'),
    async (req: ModAuthedRequest, res: Response) => {
      const note = typeof req.body?.resolutionNote === 'string'
        ? req.body.resolutionNote
        : typeof req.body?.note === 'string'
          ? req.body.note
          : null;
      const result = await markMemberReportNotViolation(
        db,
        req.modGuildId!,
        paramStr(req.params.id),
        req.modActor!,
        note,
      );
      if (!result.ok) {
        res.status(result.status).json({error: result.error, code: result.code});
        return;
      }
      res.json({report: result.report});
    },
  );

  app.patch(
    '/api/v1/staff/moderation/reports/:id',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_reports'),
    async (req: ModAuthedRequest, res: Response) => {
      const repId = paramStr(req.params.id);
      const existing = await getMemberReportById(db, req.modGuildId!, repId);
      if (!existing) {
        res.status(404).json({error: 'Report not found.'});
        return;
      }
      if (existing.linkedPunishmentId) {
        res.status(409).json({
          error: `This report is already resolved by punishment ${existing.linkedPunishmentCode ?? existing.linkedPunishmentId}.`,
          code: 'REPORT_ALREADY_RESOLVED',
        });
        return;
      }

      let linkedCaseId: string | null = null;
      if (req.body?.convertToCase && !existing.linkedCaseId) {
        const created = await createModerationCase(db, {
          guildId: req.modGuildId!,
          memberId: existing.targetDiscordId,
          memberUsername: existing.targetUsername,
          channelId: existing.channelId,
          category: 'custom_rules',
          source: 'report',
          actionTaken: 'staff_review',
          actionsPerformed: [`Converted from member report ${existing.id}`],
          reason: existing.reason,
          originalMessage: existing.messageContent ?? existing.evidenceText,
          moderatorUserId: req.modActor!.userId,
          moderatorDiscordId: req.modActor!.discordUserId,
          moderatorHandle: req.modActor!.handle,
          status: 'open',
        });
        linkedCaseId = created.caseRecord.id;
      }
      const updated = await updateMemberReport(
        db,
        req.modGuildId!,
        repId,
        {
          status: String(req.body?.status ?? 'reviewing'),
          resolutionNote: req.body?.resolutionNote,
          linkedCaseId,
        },
        req.modActor!,
      );
      if (!updated) {
        res.status(404).json({error: 'Report not found.'});
        return;
      }
      res.json({report: updated, createdCaseId: linkedCaseId});
    },
  );

  app.post(
    '/api/v1/staff/moderation/appeals/:id/review',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.review_appeals'),
    async (req: ModAuthedRequest, res: Response) => {
      const status = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'denied' ? 'denied' : null;
      if (!status) {
        res.status(400).json({error: 'Decision status must be "approved" or "denied".'});
        return;
      }
      const result = await reviewAppeal(
        db,
        req.modGuildId!,
        paramStr(req.params.id),
        {status, decisionNote: typeof req.body?.decisionNote === 'string' ? req.body.decisionNote : null},
        req.modActor!,
      );
      if (!result.ok) {
        res.status(result.code === 'SELF_APPROVAL_BLOCKED' ? 403 : 404).json(result);
        return;
      }
      res.json(result);
    },
  );

  app.post(
    '/api/v1/staff/moderation/announcements',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_announcements'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const ann = await createAnnouncement(db, req.modGuildId!, req.body ?? {}, req.modActor!);
        res.status(201).json({announcement: ann});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Invalid announcement.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/moderation/announcements/:id',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_announcements'),
    async (req: ModAuthedRequest, res: Response) => {
      const ok = await deleteAnnouncement(db, req.modGuildId!, paramStr(req.params.id));
      if (!ok) {
        res.status(404).json({error: 'Announcement not found.'});
        return;
      }
      res.json({ok: true});
    },
  );

  app.post(
    '/api/v1/staff/moderation/restrictions',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_restrictions'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const restriction = await createChannelRestriction(db, req.modGuildId!, req.body ?? {}, req.modActor!);
        if (config.discord.botToken && restriction.restrictionType === 'slowmode') {
          await setChannelSlowmode({
            config,
            channelId: restriction.channelId,
            slowmodeSeconds: restriction.slowmodeSeconds,
            reason: restriction.reason,
            fetchImpl,
          });
        }
        res.status(201).json({restriction});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Invalid channel restriction.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/moderation/restrictions/:id/lift',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_restrictions'),
    async (req: ModAuthedRequest, res: Response) => {
      const updated = await liftChannelRestriction(db, req.modGuildId!, paramStr(req.params.id));
      if (!updated) {
        res.status(404).json({error: 'Restriction not found.'});
        return;
      }
      if (config.discord.botToken && updated.restrictionType === 'slowmode') {
        await setChannelSlowmode({
          config,
          channelId: updated.channelId,
          slowmodeSeconds: 0,
          reason: 'Temporary restriction lifted',
          fetchImpl,
        });
      }
      res.json({restriction: updated});
    },
  );

  app.post(
    '/api/v1/staff/moderation/bot/register-commands',
    requireSession,
    csrfMiddleware,
    requireModPerm('mod.manage_modules'),
    async (req: ModAuthedRequest, res: Response) => {
      try {
        const result = await registerDiscordModerationCommands(config, {
          scope: req.body?.scope === 'global' ? 'global' : 'guild',
          includeCoreCommands: req.body?.includeCoreCommands !== false,
          fetchImpl,
        });
        res.json({result});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : 'Failed to register commands.'});
      }
    },
  );

  // ---------- Bot Worker Synchronization Endpoints (Bearer DISCORD_BOT_SECRET) ----------

  app.get('/api/v1/discord/bot/moderation/config', requireBotSecret, async (req: Request, res: Response) => {
    const guildId = resolveEffectiveGuildId(
      config,
      typeof req.query.guildId === 'string' ? req.query.guildId : undefined,
    );
    const [modConfig, rules, policies] = await Promise.all([
      getModerationConfig(db, guildId),
      listFilterRules(db, guildId),
      listEscalationPolicies(db, guildId),
    ]);
    res.json({config: modConfig, rules, policies});
  });

  app.post('/api/v1/discord/bot/moderation/events/message', requireBotSecret, async (req: Request, res: Response) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
      const result = await processDiscordMessageEvent({
        config,
        db,
        event: {
          guildId,
          messageId: typeof b.messageId === 'string' ? b.messageId : null,
          channelId: String(b.channelId ?? ''),
          channelName: typeof b.channelName === 'string' ? b.channelName : null,
          memberId: String(b.memberId ?? ''),
          memberUsername: String(b.memberUsername ?? 'unknown'),
          memberDisplayName: typeof b.memberDisplayName === 'string' ? b.memberDisplayName : undefined,
          memberAvatarUrl: typeof b.memberAvatarUrl === 'string' ? b.memberAvatarUrl : null,
          memberRoleIds: Array.isArray(b.memberRoleIds) ? b.memberRoleIds.map(String) : [],
          isBot: Boolean(b.isBot),
          content: String(b.content ?? ''),
          timestampMs: typeof b.timestampMs === 'number' ? b.timestampMs : undefined,
          evidenceImageBase64:
            typeof b.evidenceImageBase64 === 'string'
              ? b.evidenceImageBase64
              : typeof b.screenshotDataUrl === 'string'
                ? b.screenshotDataUrl
                : null,
          evidenceImageMime: typeof b.evidenceImageMime === 'string' ? b.evidenceImageMime : null,
          evidenceImageName: typeof b.evidenceImageName === 'string' ? b.evidenceImageName : null,
          evidenceImageUrl:
            typeof b.evidenceImageUrl === 'string'
              ? b.evidenceImageUrl
              : typeof b.screenshotUrl === 'string'
                ? b.screenshotUrl
                : null,
        },
        fetchImpl,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Message processing failed.'});
    }
  });

  app.post('/api/v1/discord/bot/moderation/events/member-join', requireBotSecret, async (req: Request, res: Response) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
      const result = await processDiscordMemberJoinEvent({
        config,
        db,
        event: {
          guildId,
          memberId: String(b.memberId ?? ''),
          memberUsername: String(b.memberUsername ?? 'unknown'),
          memberDisplayName: typeof b.memberDisplayName === 'string' ? b.memberDisplayName : undefined,
          memberAvatarUrl: typeof b.memberAvatarUrl === 'string' ? b.memberAvatarUrl : null,
          isBot: Boolean(b.isBot),
          isVerified: Boolean(b.isVerified),
          timestampMs: typeof b.timestampMs === 'number' ? b.timestampMs : undefined,
        },
        fetchImpl,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Member join processing failed.'});
    }
  });

  app.post('/api/v1/discord/bot/moderation/events/member-leave', requireBotSecret, async (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
    const result = await processDiscordMemberLeaveEvent({
      config,
      db,
      event: {
        guildId,
        memberId: String(b.memberId ?? ''),
        memberUsername: String(b.memberUsername ?? 'unknown'),
      },
      fetchImpl,
    });
    res.json(result);
  });

  app.post('/api/v1/discord/bot/moderation/autorole-results', requireBotSecret, async (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
    const log = await recordAutoRoleLog(db, {
      guildId,
      memberId: String(b.memberId ?? ''),
      memberUsername: typeof b.memberUsername === 'string' ? b.memberUsername : null,
      roleId: String(b.roleId ?? ''),
      status: b.status === 'assigned' || b.status === 'skipped' || b.status === 'delayed' ? b.status : 'failed',
      httpStatus: typeof b.httpStatus === 'number' ? b.httpStatus : null,
      errorMessage: typeof b.errorMessage === 'string' ? b.errorMessage : null,
      triggerType: b.triggerType === 'verification' || b.triggerType === 'manual' ? b.triggerType : 'join',
    });
    res.status(201).json({log});
  });

  app.post('/api/v1/discord/bot/moderation/reports', requireBotSecret, async (req: Request, res: Response) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
      const targetDiscordId = String(b.targetDiscordId ?? '').trim();
      if (!targetDiscordId) {
        res.status(400).json({error: 'targetDiscordId is required.'});
        return;
      }
      const report = await createMemberReport(db, {
        guildId,
        source: typeof b.source === 'string' ? b.source : 'discord_report',
        reporterDiscordId: String(b.reporterDiscordId ?? 'auto-detector'),
        reporterUsername: String(b.reporterUsername ?? 'Discord Auto-Detector'),
        targetDiscordId,
        targetUsername: String(b.targetUsername ?? 'unknown'),
        channelId: typeof b.channelId === 'string' ? b.channelId : null,
        channelName: typeof b.channelName === 'string' ? b.channelName : null,
        messageId: typeof b.messageId === 'string' ? b.messageId : null,
        messageContent: typeof b.messageContent === 'string' ? b.messageContent : null,
        messageTimestampIso: typeof b.messageTimestampIso === 'string' ? b.messageTimestampIso : null,
        reason: String(b.reason ?? ''),
        evidenceText: typeof b.evidenceText === 'string' ? b.evidenceText : null,
        evidenceImageBase64:
          typeof b.evidenceImageBase64 === 'string'
            ? b.evidenceImageBase64
            : typeof b.screenshotDataUrl === 'string'
              ? b.screenshotDataUrl
              : null,
        evidenceImageMime: typeof b.evidenceImageMime === 'string' ? b.evidenceImageMime : null,
        evidenceImageName: typeof b.evidenceImageName === 'string' ? b.evidenceImageName : null,
        evidenceImageUrl:
          typeof b.evidenceImageUrl === 'string'
            ? b.evidenceImageUrl
            : typeof b.screenshotUrl === 'string'
              ? b.screenshotUrl
              : null,
      });
      res.status(201).json({report});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Could not create Discord report.'});
    }
  });

  app.post('/api/v1/discord/bot/moderation/suggestions', requireBotSecret, async (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
    const suggestion = await createSuggestion(db, {
      guildId,
      authorDiscordId: String(b.authorDiscordId ?? ''),
      authorUsername: String(b.authorUsername ?? 'unknown'),
      title: String(b.title ?? ''),
      content: String(b.content ?? ''),
    });
    res.status(201).json({suggestion});
  });

  app.post('/api/v1/discord/bot/moderation/appeals', requireBotSecret, async (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const guildId = resolveEffectiveGuildId(config, typeof b.guildId === 'string' ? b.guildId : undefined);
    const appeal = await createAppeal(db, {
      guildId,
      caseId: typeof b.caseId === 'string' ? b.caseId : null,
      memberDiscordId: String(b.memberDiscordId ?? ''),
      memberUsername: String(b.memberUsername ?? 'unknown'),
      appealText: String(b.appealText ?? ''),
    });
    res.status(201).json({appeal});
  });

  app.get('/api/v1/discord/bot/moderation/cases/:memberId/history', requireBotSecret, async (req: Request, res: Response) => {
    const guildId = resolveEffectiveGuildId(
      config,
      typeof req.query.guildId === 'string' ? req.query.guildId : undefined,
    );
    const result = await listModerationCases(db, guildId, {
      memberId: paramStr(req.params.memberId),
      limit: 20,
    });
    res.json(result);
  });
}
