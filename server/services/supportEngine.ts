import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {sendSupportTemplateEmail} from './supportMailer.ts';
import {
  appendTicketActivity,
  getAllSupportSettings,
  mapWorkflowToLegacyStatus,
  normalizePriority,
  normalizeWorkflowStatus,
  toTicketUrlSlug,
  type SupportMailerDispatchHooks,
  type TicketPriority,
} from './supportRepo.ts';

export interface AutomationCondition {
  field:
    | 'category_slug'
    | 'subcategory_id'
    | 'workflow_status'
    | 'priority'
    | 'assigned_agent_id'
    | 'assigned_team_id'
    | 'tags'
    | 'keywords'
    | 'hours_since_update';
  operator: 'equals' | 'not_equals' | 'contains_any' | 'is_empty' | 'gte';
  value: string;
}

export interface AutomationAction {
  type:
    | 'assign_agent'
    | 'assign_team'
    | 'set_priority'
    | 'set_status'
    | 'add_tag'
    | 'remove_tag'
    | 'escalate'
    | 'add_internal_note';
  value: string;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function evaluateCondition(
  cond: AutomationCondition,
  ticket: Record<string, unknown>,
  nowMs: number,
): boolean {
  const tags = parseJson<string[]>(ticket.tags_json, []);
  const textBlob = `${String(ticket.subject ?? '')} ${String(ticket.message ?? '')}`.toLowerCase();

  switch (cond.field) {
    case 'category_slug': {
      const val = String(ticket.category_slug ?? '').toLowerCase();
      return cond.operator === 'not_equals'
        ? val !== cond.value.toLowerCase()
        : val === cond.value.toLowerCase();
    }
    case 'subcategory_id': {
      const val = String(ticket.subcategory_id ?? '').toLowerCase();
      return cond.operator === 'not_equals'
        ? val !== cond.value.toLowerCase()
        : val === cond.value.toLowerCase();
    }
    case 'workflow_status': {
      const val = normalizeWorkflowStatus(ticket.workflow_status ?? ticket.status);
      return cond.operator === 'not_equals' ? val !== cond.value : val === cond.value;
    }
    case 'priority': {
      const val = normalizePriority(ticket.priority);
      return cond.operator === 'not_equals' ? val !== cond.value : val === cond.value;
    }
    case 'assigned_agent_id': {
      const val = ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : '';
      if (cond.operator === 'is_empty') return !val;
      return cond.operator === 'not_equals' ? val !== cond.value : val === cond.value;
    }
    case 'assigned_team_id': {
      const val = ticket.assigned_team_id ? String(ticket.assigned_team_id) : '';
      if (cond.operator === 'is_empty') return !val;
      return cond.operator === 'not_equals' ? val !== cond.value : val === cond.value;
    }
    case 'tags': {
      const needles = cond.value
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      return needles.some((n) => tags.some((t) => t.toLowerCase() === n));
    }
    case 'keywords': {
      const needles = cond.value
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      return needles.some((n) => textBlob.includes(n));
    }
    case 'hours_since_update': {
      const updatedMs = Date.parse(String(ticket.updated_at ?? ''));
      if (!Number.isFinite(updatedMs)) return false;
      const elapsedHours = (nowMs - updatedMs) / 3_600_000;
      const threshold = Number(cond.value);
      return Number.isFinite(threshold) && elapsedHours >= threshold;
    }
  }
  return false;
}

export async function evaluateAutomationRulesForTicket(
  db: MapleDatabase,
  triggerEvent: 'ticket_created' | 'customer_reply' | 'agent_reply' | 'schedule_tick',
  ticketId: string,
  nowMs = Date.now(),
): Promise<{executedRules: string[]}> {
  const ticket = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM support_tickets WHERE id = $1`,
    [ticketId],
  );
  if (!ticket) return {executedRules: []};

  const rules = await db.queryAll<{
    id: string;
    name: string;
    conditions_json: string;
    actions_json: string;
    run_once_per_ticket: number | boolean;
  }>(
    `SELECT id, name, conditions_json, actions_json, run_once_per_ticket
     FROM support_automation_rules
     WHERE is_enabled = 1 AND trigger_event = $1
     ORDER BY priority_order ASC, created_at ASC`,
    [triggerEvent],
  );

  const executedRules: string[] = [];
  const nowIso = new Date(nowMs).toISOString();

  for (const rule of rules) {
    const runOnce = rule.run_once_per_ticket === 1 || rule.run_once_per_ticket === true;
    if (runOnce) {
      const prevRun = await db.queryOne<{id: string}>(
        `SELECT id FROM support_automation_runs WHERE rule_id = $1 AND ticket_id = $2 AND status = 'matched_executed'`,
        [rule.id, ticketId],
      );
      if (prevRun) continue;
    }

    const conditions = parseJson<AutomationCondition[]>(rule.conditions_json, []);
    const actions = parseJson<AutomationAction[]>(rule.actions_json, []);
    const matches =
      conditions.length === 0 ||
      conditions.every((cond) => evaluateCondition(cond, ticket, nowMs));
    if (!matches) continue;

    try {
      let nextStatus = normalizeWorkflowStatus(ticket.workflow_status ?? ticket.status);
      let nextPriority: TicketPriority = normalizePriority(ticket.priority);
      let nextAgentId = (ticket.assigned_agent_id as string | null) ?? null;
      let nextTeamId = (ticket.assigned_team_id as string | null) ?? null;
      let escalated = ticket.escalated === 1 || ticket.escalated === true;
      let tags = parseJson<string[]>(ticket.tags_json, []);
      const appliedActions: string[] = [];

      for (const act of actions) {
        switch (act.type) {
          case 'assign_agent':
            nextAgentId = act.value || null;
            appliedActions.push(`assign_agent:${act.value}`);
            break;
          case 'assign_team':
            nextTeamId = act.value || null;
            appliedActions.push(`assign_team:${act.value}`);
            break;
          case 'set_priority':
            nextPriority = normalizePriority(act.value);
            appliedActions.push(`set_priority:${nextPriority}`);
            break;
          case 'set_status':
            nextStatus = normalizeWorkflowStatus(act.value);
            appliedActions.push(`set_status:${nextStatus}`);
            break;
          case 'add_tag': {
            const cleaned = act.value.trim().toLowerCase();
            if (cleaned && !tags.includes(cleaned)) {
              tags = [...tags, cleaned];
            }
            appliedActions.push(`add_tag:${cleaned}`);
            break;
          }
          case 'remove_tag': {
            const cleaned = act.value.trim().toLowerCase();
            tags = tags.filter((t) => t !== cleaned);
            appliedActions.push(`remove_tag:${cleaned}`);
            break;
          }
          case 'escalate':
            escalated = true;
            appliedActions.push('escalate');
            break;
          case 'add_internal_note':
            if (act.value.trim()) {
              await db.execute(
                `INSERT INTO support_ticket_messages (
                  id, ticket_id, author_user_id, author_name, author_handle, author_type,
                  visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
                ) VALUES ($1, $2, NULL, 'Automation Engine', 'system', 'system', 'internal', $3, 'plain', '[]', 1, $4, $5)`,
                [
                  `msg_${crypto.randomUUID().replace(/-/g, '')}`,
                  ticketId,
                  act.value.trim().slice(0, 2000),
                  nowIso,
                  nowIso,
                ],
              );
              appliedActions.push('add_internal_note');
            }
            break;
        }
      }

      await db.execute(
        `UPDATE support_tickets
         SET workflow_status = $1,
             status = $2,
             priority = $3,
             assigned_agent_id = $4,
             assigned_staff_id = COALESCE($4, assigned_staff_id),
             assigned_team_id = $5,
             tags_json = $6,
             escalated = $7,
             escalated_at = CASE WHEN $7 = 1 AND escalated_at IS NULL THEN $8 ELSE escalated_at END,
             updated_at = $8
         WHERE id = $9`,
        [
          nextStatus,
          mapWorkflowToLegacyStatus(nextStatus),
          nextPriority,
          nextAgentId,
          nextTeamId,
          JSON.stringify(tags),
          escalated ? 1 : 0,
          nowIso,
          ticketId,
        ],
      );

      await db.execute(
        `UPDATE support_automation_rules SET run_count = run_count + 1, last_run_at = $1 WHERE id = $2`,
        [nowIso, rule.id],
      );

      await db.execute(
        `INSERT INTO support_automation_runs (id, rule_id, rule_name, ticket_id, status, details_json, error_message, executed_at)
         VALUES ($1, $2, $3, $4, 'matched_executed', $5, NULL, $6)`,
        [
          `arun_${crypto.randomUUID().replace(/-/g, '')}`,
          rule.id,
          rule.name,
          ticketId,
          JSON.stringify({actions: appliedActions}),
          nowIso,
        ],
      );

      await appendTicketActivity(db, {
        ticketId,
        actorUserId: null,
        actorName: 'Automation Engine',
        activityType: 'automation_rule_ran',
        visibility: 'internal',
        summary: `Rule "${rule.name}" executed (${appliedActions.join(', ')})`,
        createdAtIso: nowIso,
      });

      executedRules.push(rule.id);
    } catch (err) {
      await db.execute(
        `INSERT INTO support_automation_runs (id, rule_id, rule_name, ticket_id, status, details_json, error_message, executed_at)
         VALUES ($1, $2, $3, $4, 'failed', '{}', $5, $6)`,
        [
          `arun_${crypto.randomUUID().replace(/-/g, '')}`,
          rule.id,
          rule.name,
          ticketId,
          err instanceof Error ? err.message.slice(0, 400) : 'Rule execution error',
          nowIso,
        ],
      );
    }
  }

  return {executedRules};
}

export type SupportCronTriggerSource =
  | 'cron_http'
  | 'admin_manual'
  | 'local_interval'
  | 'test';

export interface SupportWorkflowErrorItem {
  ticketId: string;
  ticketCode: string;
  stage:
    | 'inactivity_1'
    | 'inactivity_2'
    | 'inactivity_auto_solve'
    | 'inactivity_auto_close'
    | 'csat'
    | 'schedule_rule'
    | 'stale_cleanup'
    | 'engine';
  message: string;
}

export interface ProcessScheduledSupportWorkflowsResult {
  runId: string;
  triggerSource: SupportCronTriggerSource;
  skippedConcurrent: boolean;
  dueProcessedCount: number;
  inactivityReminder1Sent: number;
  inactivityReminder2Sent: number;
  inactivityAutoSolved: number;
  inactivityAutoClosed: number;
  csatSent: number;
  scheduleRulesEvaluated: number;
  errorsCount: number;
  errors: SupportWorkflowErrorItem[];
}

const SUPPORT_WORKFLOW_LOCK_NAME = 'support_workflows';
const DEFAULT_LOCK_TTL_MS = 120_000;

export async function acquireSupportCronLock(
  db: MapleDatabase,
  ownerToken: string,
  ttlMs = DEFAULT_LOCK_TTL_MS,
): Promise<boolean> {
  const safeTtlMs = Math.max(1000, Math.min(ttlMs, 900_000));
  const wallNowMs = Date.now();
  const wallNowIso = new Date(wallNowMs).toISOString();
  const lockedUntilIso = new Date(wallNowMs + safeTtlMs).toISOString();

  await db.execute(
    `INSERT INTO support_cron_locks (lock_name, owner_token, locked_until, acquired_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (lock_name) DO NOTHING`,
    [SUPPORT_WORKFLOW_LOCK_NAME, ownerToken, lockedUntilIso, wallNowIso],
  );

  const claimRes = await db.execute(
    `UPDATE support_cron_locks
     SET owner_token = $1,
         locked_until = $2,
         acquired_at = $3
     WHERE lock_name = $4
       AND (owner_token = $1 OR locked_until <= $3)`,
    [ownerToken, lockedUntilIso, wallNowIso, SUPPORT_WORKFLOW_LOCK_NAME],
  );

  return claimRes.rowCount === 1;
}

export async function releaseSupportCronLock(
  db: MapleDatabase,
  ownerToken: string,
): Promise<void> {
  const expiredIso = new Date(0).toISOString();
  await db.execute(
    `UPDATE support_cron_locks
     SET locked_until = $1
     WHERE lock_name = $2 AND owner_token = $3`,
    [expiredIso, SUPPORT_WORKFLOW_LOCK_NAME, ownerToken],
  );
}

export async function processScheduledSupportWorkflows(
  db: MapleDatabase,
  config: ServerConfig,
  options: {
    nowOverride?: Date;
    mailerHooks?: SupportMailerDispatchHooks;
    triggerSource?: SupportCronTriggerSource;
    lockTtlMs?: number;
  } = {},
): Promise<ProcessScheduledSupportWorkflowsResult> {
  const triggerSource: SupportCronTriggerSource = options.triggerSource ?? 'test';
  const runId = `cron_${crypto.randomUUID().replace(/-/g, '')}`;
  const ownerToken = `owner_${crypto.randomUUID().replace(/-/g, '')}`;
  const startedWallMs = Date.now();
  const startedWallIso = new Date(startedWallMs).toISOString();

  const lockAcquired = await acquireSupportCronLock(
    db,
    ownerToken,
    options.lockTtlMs ?? DEFAULT_LOCK_TTL_MS,
  );

  if (!lockAcquired) {
    const skippedResult: ProcessScheduledSupportWorkflowsResult = {
      runId,
      triggerSource,
      skippedConcurrent: true,
      dueProcessedCount: 0,
      inactivityReminder1Sent: 0,
      inactivityReminder2Sent: 0,
      inactivityAutoSolved: 0,
      inactivityAutoClosed: 0,
      csatSent: 0,
      scheduleRulesEvaluated: 0,
      errorsCount: 0,
      errors: [],
    };
    await db.execute(
      `INSERT INTO support_cron_runs (
        id, trigger_source, status, started_at, finished_at, duration_ms, summary_json, errors_json
      ) VALUES ($1, $2, 'skipped_concurrent', $3, $3, 0, $4, '[]')`,
      [runId, triggerSource, startedWallIso, JSON.stringify(skippedResult)],
    );
    console.warn(
      JSON.stringify({
        event: 'support_cron_skipped_concurrent',
        runId,
        triggerSource,
      }),
    );
    return skippedResult;
  }

  await db.execute(
    `INSERT INTO support_cron_runs (
      id, trigger_source, status, started_at, finished_at, duration_ms, summary_json, errors_json
    ) VALUES ($1, $2, 'running', $3, NULL, NULL, '{}', '[]')`,
    [runId, triggerSource, startedWallIso],
  );

  const now = options.nowOverride ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  let dueProcessedCount = 0;
  let inactivityReminder1Sent = 0;
  let inactivityReminder2Sent = 0;
  let inactivityAutoSolved = 0;
  let inactivityAutoClosed = 0;
  let csatSent = 0;
  let scheduleRulesEvaluated = 0;
  const errors: SupportWorkflowErrorItem[] = [];

  try {
    const settings = await getAllSupportSettings(db);

    if (settings.inactivity.enabled) {
      const dueInactivity = await db.queryAll<{
        id: string;
        ticket_code: string | null;
        sender_name: string;
        sender_email: string;
        subject: string;
        workflow_status: string | null;
        status: string;
        solved_reason: string | null;
        solved_at: string | null;
        last_agent_reply_at: string | null;
        inactivity_stage: number;
        inactivity_next_run_at: string;
        updated_at: string;
      }>(
        `SELECT id, ticket_code, sender_name, sender_email, subject, workflow_status, status,
                solved_reason, solved_at, last_agent_reply_at, inactivity_stage, inactivity_next_run_at, updated_at
         FROM support_tickets
         WHERE inactivity_next_run_at IS NOT NULL AND inactivity_next_run_at <= $1
         ORDER BY inactivity_next_run_at ASC
         LIMIT 200`,
        [nowIso],
      );

      for (const t of dueInactivity) {
        const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
        const stage = Number(t.inactivity_stage ?? 0);
        const ticketCode = t.ticket_code ?? t.id;
        const anchor = t.last_agent_reply_at ?? t.solved_at ?? t.updated_at;
        const errStage: SupportWorkflowErrorItem['stage'] =
          wf === 'pending' && stage === 0
            ? 'inactivity_1'
            : wf === 'pending' && stage === 1
              ? 'inactivity_2'
              : wf === 'pending' && stage === 2
                ? 'inactivity_auto_solve'
                : wf === 'solved' && stage === 3
                  ? 'inactivity_auto_close'
                  : 'stale_cleanup';

        try {
          if (wf === 'pending' && stage === 0) {
            const nextRunAt = new Date(
              nowMs + settings.inactivity.reminder2AfterHours * 3_600_000,
            ).toISOString();
            const dedupeKey = `inact_1_${t.id}_${anchor}`;
            const mail = await sendSupportTemplateEmail(db, config, {
              templateKey: 'inactivity_reminder_1',
              ticketId: ticketCode,
              toEmail: t.sender_email,
              recipientName: t.sender_name,
              variables: {
                ticket_id: ticketCode,
                ticket_subject: t.subject,
                customer_name: t.sender_name,
                ticket_status: 'pending',
                ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
              },
              dedupeKey,
              hook: options.mailerHooks?.onTemplateEmail,
            });
            if (mail.status === 'failed') {
              errors.push({
                ticketId: t.id,
                ticketCode,
                stage: 'inactivity_1',
                message: `Inactivity reminder #1 email delivery failed; ticket left at stage 0 for retry.${mail.errorMessage ? ` (${mail.errorMessage})` : ''}`,
              });
              continue;
            }
            const upd = await db.execute(
              `UPDATE support_tickets
               SET inactivity_stage = 1,
                   inactivity_next_run_at = $1,
                   updated_at = $2
               WHERE id = $3
                 AND workflow_status = 'pending'
                 AND inactivity_stage = 0`,
              [nextRunAt, nowIso, t.id],
            );
            if (upd.rowCount === 1) {
              dueProcessedCount++;
              if (mail.status !== 'skipped') {
                inactivityReminder1Sent++;
              }
              await appendTicketActivity(db, {
                ticketId: t.id,
                actorUserId: null,
                actorName: 'Automated Support Engine',
                activityType: 'inactivity_reminder_1',
                visibility: 'public',
                summary: 'Sent 48h customer inactivity reminder #1',
                createdAtIso: nowIso,
              });
            }
          } else if (wf === 'pending' && stage === 1) {
            const nextRunAt = new Date(
              nowMs + settings.inactivity.autoSolveAfterHours * 3_600_000,
            ).toISOString();
            const dedupeKey = `inact_2_${t.id}_${anchor}`;
            const mail = await sendSupportTemplateEmail(db, config, {
              templateKey: 'inactivity_reminder_2',
              ticketId: ticketCode,
              toEmail: t.sender_email,
              recipientName: t.sender_name,
              variables: {
                ticket_id: ticketCode,
                ticket_subject: t.subject,
                customer_name: t.sender_name,
                ticket_status: 'pending',
                ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
              },
              dedupeKey,
              hook: options.mailerHooks?.onTemplateEmail,
            });
            if (mail.status === 'failed') {
              errors.push({
                ticketId: t.id,
                ticketCode,
                stage: 'inactivity_2',
                message: `Inactivity reminder #2 email delivery failed; ticket left at stage 1 for retry.${mail.errorMessage ? ` (${mail.errorMessage})` : ''}`,
              });
              continue;
            }
            const upd = await db.execute(
              `UPDATE support_tickets
               SET inactivity_stage = 2,
                   inactivity_next_run_at = $1,
                   updated_at = $2
               WHERE id = $3
                 AND workflow_status = 'pending'
                 AND inactivity_stage = 1`,
              [nextRunAt, nowIso, t.id],
            );
            if (upd.rowCount === 1) {
              dueProcessedCount++;
              if (mail.status !== 'skipped') {
                inactivityReminder2Sent++;
              }
              await appendTicketActivity(db, {
                ticketId: t.id,
                actorUserId: null,
                actorName: 'Automated Support Engine',
                activityType: 'inactivity_reminder_2',
                visibility: 'public',
                summary: 'Sent final customer inactivity reminder #2',
                createdAtIso: nowIso,
              });
            }
          } else if (wf === 'pending' && stage === 2) {
            const nextCloseAt = new Date(
              nowMs + settings.inactivity.autoCloseAfterHours * 3_600_000,
            ).toISOString();
            const dedupeKey = `inact_3_${t.id}_${anchor}`;
            const mail = await sendSupportTemplateEmail(db, config, {
              templateKey: 'inactivity_auto_solved',
              ticketId: ticketCode,
              toEmail: t.sender_email,
              recipientName: t.sender_name,
              variables: {
                ticket_id: ticketCode,
                ticket_subject: t.subject,
                customer_name: t.sender_name,
                ticket_status: 'solved',
                ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
              },
              dedupeKey,
              hook: options.mailerHooks?.onTemplateEmail,
            });
            if (mail.status === 'failed') {
              errors.push({
                ticketId: t.id,
                ticketCode,
                stage: 'inactivity_auto_solve',
                message: `Auto-solve notification email failed; ticket left pending for retry.${mail.errorMessage ? ` (${mail.errorMessage})` : ''}`,
              });
              continue;
            }

            const transitioned = await db.transaction(async (tx) => {
              const upd = await tx.execute(
                `UPDATE support_tickets
                 SET workflow_status = 'solved',
                     status = 'resolved',
                     solved_at = $1,
                     solved_reason = 'inactivity_auto',
                     inactivity_stage = 3,
                     inactivity_next_run_at = $2,
                     updated_at = $1
                 WHERE id = $3
                   AND workflow_status = 'pending'
                   AND inactivity_stage = 2`,
                [nowIso, nextCloseAt, t.id],
              );
              if (upd.rowCount !== 1) return false;
              await tx.execute(
                `INSERT INTO support_ticket_messages (
                  id, ticket_id, author_user_id, author_name, author_handle, author_type,
                  visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
                ) VALUES ($1, $2, NULL, 'Automated Support Engine', 'system', 'system', 'public', $3, 'plain', '[]', 1, $4, $5)`,
                [
                  `msg_${crypto.randomUUID().replace(/-/g, '')}`,
                  t.id,
                  'This ticket was automatically marked Solved due to no customer reply after two reminders. Reply or click Reopen if you still need assistance.',
                  nowIso,
                  nowIso,
                ],
              );
              await appendTicketActivity(tx, {
                ticketId: t.id,
                actorUserId: null,
                actorName: 'Automated Support Engine',
                activityType: 'inactivity_auto_solved',
                visibility: 'public',
                summary: 'Automatically marked Solved due to inactivity',
                createdAtIso: nowIso,
              });
              return true;
            });
            if (transitioned) {
              dueProcessedCount++;
              inactivityAutoSolved++;
            }
          } else if (wf === 'solved' && t.solved_reason === 'inactivity_auto' && stage === 3) {
            const dedupeKey = `inact_4_${t.id}_${anchor}`;
            const mail = await sendSupportTemplateEmail(db, config, {
              templateKey: 'ticket_closed',
              ticketId: ticketCode,
              toEmail: t.sender_email,
              recipientName: t.sender_name,
              variables: {
                ticket_id: ticketCode,
                ticket_subject: t.subject,
                customer_name: t.sender_name,
                ticket_status: 'closed',
                ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
              },
              dedupeKey,
              hook: options.mailerHooks?.onTemplateEmail,
            });
            if (mail.status === 'failed') {
              errors.push({
                ticketId: t.id,
                ticketCode,
                stage: 'inactivity_auto_close',
                message: `Auto-close notification email failed; ticket left solved for retry.${mail.errorMessage ? ` (${mail.errorMessage})` : ''}`,
              });
              continue;
            }

            const transitioned = await db.transaction(async (tx) => {
              const upd = await tx.execute(
                `UPDATE support_tickets
                 SET workflow_status = 'closed',
                     status = 'closed',
                     closed_at = $1,
                     inactivity_stage = 4,
                     inactivity_next_run_at = NULL,
                     inactivity_stopped_reason = 'auto_closed',
                     updated_at = $1
                 WHERE id = $2
                   AND workflow_status = 'solved'
                   AND solved_reason = 'inactivity_auto'
                   AND inactivity_stage = 3`,
                [nowIso, t.id],
              );
              if (upd.rowCount !== 1) return false;
              await appendTicketActivity(tx, {
                ticketId: t.id,
                actorUserId: null,
                actorName: 'Automated Support Engine',
                activityType: 'inactivity_auto_closed',
                visibility: 'public',
                summary: 'Automatically closed 72h after inactivity auto-solve',
                createdAtIso: nowIso,
              });
              return true;
            });
            if (transitioned) {
              dueProcessedCount++;
              inactivityAutoClosed++;
            }
          } else {
            await db.execute(
              `UPDATE support_tickets SET inactivity_next_run_at = NULL WHERE id = $1`,
              [t.id],
            );
          }
        } catch (err) {
          errors.push({
            ticketId: t.id,
            ticketCode,
            stage: errStage,
            message: err instanceof Error ? err.message.slice(0, 300) : 'Unexpected inactivity workflow error',
          });
        }
      }
    }

    if (settings.csat.enabled) {
      const dueCsat = await db.queryAll<{
        id: string;
        ticket_code: string | null;
        sender_name: string;
        sender_email: string;
        subject: string;
        workflow_status: string | null;
        status: string;
        solved_at: string | null;
      }>(
        `SELECT id, ticket_code, sender_name, sender_email, subject, workflow_status, status, solved_at
         FROM support_tickets
         WHERE workflow_status = 'solved'
           AND csat_due_at IS NOT NULL
           AND csat_due_at <= $1
           AND csat_sent_at IS NULL
           AND csat_cancelled = 0
         ORDER BY csat_due_at ASC
         LIMIT 200`,
        [nowIso],
      );

      for (const t of dueCsat) {
        const ticketCode = t.ticket_code ?? t.id;
        try {
          const existingFeedback = await db.queryOne<{id: string}>(
            `SELECT id FROM support_csat_feedback WHERE ticket_id = $1`,
            [t.id],
          );
          if (existingFeedback) {
            await db.execute(
              `UPDATE support_tickets SET csat_sent_at = $1 WHERE id = $2 AND csat_sent_at IS NULL`,
              [nowIso, t.id],
            );
            continue;
          }

          const mail = await sendSupportTemplateEmail(db, config, {
            templateKey: 'csat_request',
            ticketId: ticketCode,
            toEmail: t.sender_email,
            recipientName: t.sender_name,
            variables: {
              ticket_id: ticketCode,
              ticket_subject: t.subject,
              customer_name: t.sender_name,
              ticket_status: 'solved',
              csat_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}#csat`,
              csat_survey_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}#csat`,
              ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
            },
            ctaLabel: 'Rate Support Experience',
            ctaUrl: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}#csat`,
            dedupeKey: `csat_${t.id}_${t.solved_at ?? ''}`,
            hook: options.mailerHooks?.onTemplateEmail,
          });
          if (mail.status === 'failed') {
            errors.push({
              ticketId: t.id,
              ticketCode,
              stage: 'csat',
              message: `CSAT survey email delivery failed; left queued for retry.${mail.errorMessage ? ` (${mail.errorMessage})` : ''}`,
            });
            continue;
          }

          const upd = await db.execute(
            `UPDATE support_tickets
             SET csat_sent_at = $1
             WHERE id = $2
               AND workflow_status = 'solved'
               AND csat_sent_at IS NULL
               AND csat_cancelled = 0`,
            [nowIso, t.id],
          );
          if (upd.rowCount === 1) {
            dueProcessedCount++;
            if (mail.status !== 'skipped') {
              csatSent++;
            }
            await appendTicketActivity(db, {
              ticketId: t.id,
              actorUserId: null,
              actorName: 'Automated Support Engine',
              activityType: 'csat_invited',
              visibility: 'public',
              summary: 'Sent 24h Customer Satisfaction (CSAT) survey invitation',
              createdAtIso: nowIso,
            });
          }
        } catch (err) {
          errors.push({
            ticketId: t.id,
            ticketCode,
            stage: 'csat',
            message: err instanceof Error ? err.message.slice(0, 300) : 'Unexpected CSAT workflow error',
          });
        }
      }
    }

    // Evaluate time-based schedule_tick rules
    const scheduleRules = await db.queryAll<{id: string}>(
      `SELECT id FROM support_automation_rules WHERE is_enabled = 1 AND trigger_event = 'schedule_tick'`,
    );
    if (scheduleRules.length > 0) {
      const activeTickets = await db.queryAll<{id: string; ticket_code: string | null}>(
        `SELECT id, ticket_code FROM support_tickets WHERE workflow_status IN ('new', 'open', 'pending', 'on_hold') LIMIT 200`,
      );
      for (const t of activeTickets) {
        try {
          const res = await evaluateAutomationRulesForTicket(db, 'schedule_tick', t.id, nowMs);
          if (res.executedRules.length > 0) {
            scheduleRulesEvaluated += res.executedRules.length;
            dueProcessedCount += res.executedRules.length;
          }
        } catch (err) {
          errors.push({
            ticketId: t.id,
            ticketCode: t.ticket_code ?? t.id,
            stage: 'schedule_rule',
            message: err instanceof Error ? err.message.slice(0, 300) : 'Schedule rule evaluation error',
          });
        }
      }
    }

    const result: ProcessScheduledSupportWorkflowsResult = {
      runId,
      triggerSource,
      skippedConcurrent: false,
      dueProcessedCount,
      inactivityReminder1Sent,
      inactivityReminder2Sent,
      inactivityAutoSolved,
      inactivityAutoClosed,
      csatSent,
      scheduleRulesEvaluated,
      errorsCount: errors.length,
      errors,
    };

    const finishedWallMs = Date.now();
    const finishedWallIso = new Date(finishedWallMs).toISOString();
    const finalStatus = errors.length > 0 ? 'partial_failure' : 'completed';

    await db.execute(
      `UPDATE support_cron_runs
       SET status = $1,
           finished_at = $2,
           duration_ms = $3,
           summary_json = $4,
           errors_json = $5
       WHERE id = $6`,
      [
        finalStatus,
        finishedWallIso,
        Math.max(0, finishedWallMs - startedWallMs),
        JSON.stringify(result),
        JSON.stringify(errors),
        runId,
      ],
    );

    const baseLogPayload = {
      event: `support_cron_${finalStatus}`,
      runId,
      triggerSource,
      durationMs: Math.max(0, finishedWallMs - startedWallMs),
      dueProcessedCount,
      inactivityReminder1Sent,
      inactivityReminder2Sent,
      inactivityAutoSolved,
      inactivityAutoClosed,
      csatSent,
      scheduleRulesEvaluated,
    };
    if (errors.length > 0) {
      if (triggerSource === 'local_interval' && !config.isProduction) {
        console.info(
          JSON.stringify({
            ...baseLogPayload,
            event: 'support_cron_dev_notice',
            errorsCount: errors.length,
            firstError: errors[0]?.message,
          }),
        );
      } else {
        console.warn(
          JSON.stringify({
            ...baseLogPayload,
            errorsCount: errors.length,
            firstError: errors[0]?.message,
          }),
        );
      }
    } else if (triggerSource !== 'local_interval' || dueProcessedCount > 0) {
      console.info(JSON.stringify(baseLogPayload));
    }

    return result;
  } catch (err) {
    const finishedWallMs = Date.now();
    const finishedWallIso = new Date(finishedWallMs).toISOString();
    const msg = err instanceof Error ? err.message.slice(0, 400) : 'Fatal cron engine error';
    await db
      .execute(
        `UPDATE support_cron_runs
         SET status = 'failed',
             finished_at = $1,
             duration_ms = $2,
             errors_json = $3
         WHERE id = $4`,
        [
          finishedWallIso,
          Math.max(0, finishedWallMs - startedWallMs),
          JSON.stringify([{ticketId: 'engine', ticketCode: 'engine', stage: 'engine', message: msg}]),
          runId,
        ],
      )
      .catch(() => {});
    console.error(
      JSON.stringify({
        event: 'support_cron_failed',
        runId,
        triggerSource,
        error: msg,
      }),
    );
    throw err;
  } finally {
    await releaseSupportCronLock(db, ownerToken).catch(() => {});
  }
}
