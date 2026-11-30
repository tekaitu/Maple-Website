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

export async function processScheduledSupportWorkflows(
  db: MapleDatabase,
  config: ServerConfig,
  options: {
    nowOverride?: Date;
    mailerHooks?: SupportMailerDispatchHooks;
  } = {},
): Promise<{
  inactivityReminder1Sent: number;
  inactivityReminder2Sent: number;
  inactivityAutoSolved: number;
  inactivityAutoClosed: number;
  csatSent: number;
  scheduleRulesEvaluated: number;
}> {
  const now = options.nowOverride ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const settings = await getAllSupportSettings(db);

  let inactivityReminder1Sent = 0;
  let inactivityReminder2Sent = 0;
  let inactivityAutoSolved = 0;
  let inactivityAutoClosed = 0;
  let csatSent = 0;
  let scheduleRulesEvaluated = 0;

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
       WHERE inactivity_next_run_at IS NOT NULL AND inactivity_next_run_at <= $1`,
      [nowIso],
    );

    for (const t of dueInactivity) {
      const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
      const stage = Number(t.inactivity_stage ?? 0);
      const ticketCode = t.ticket_code ?? t.id;
      const anchor = t.last_agent_reply_at ?? t.solved_at ?? t.updated_at;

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
            ticket_url: `${config.appUrl}/support/requests/${ticketCode}`,
          },
          dedupeKey,
          hook: options.mailerHooks?.onTemplateEmail,
        });
        if (mail.status !== 'skipped') {
          inactivityReminder1Sent++;
        }
        await db.execute(
          `UPDATE support_tickets SET inactivity_stage = 1, inactivity_next_run_at = $1, updated_at = $2 WHERE id = $3`,
          [nextRunAt, nowIso, t.id],
        );
        await appendTicketActivity(db, {
          ticketId: t.id,
          actorUserId: null,
          actorName: 'Automated Support Engine',
          activityType: 'inactivity_reminder_1',
          visibility: 'public',
          summary: 'Sent 48h customer inactivity reminder #1',
          createdAtIso: nowIso,
        });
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
            ticket_url: `${config.appUrl}/support/requests/${ticketCode}`,
          },
          dedupeKey,
          hook: options.mailerHooks?.onTemplateEmail,
        });
        if (mail.status !== 'skipped') {
          inactivityReminder2Sent++;
        }
        await db.execute(
          `UPDATE support_tickets SET inactivity_stage = 2, inactivity_next_run_at = $1, updated_at = $2 WHERE id = $3`,
          [nextRunAt, nowIso, t.id],
        );
        await appendTicketActivity(db, {
          ticketId: t.id,
          actorUserId: null,
          actorName: 'Automated Support Engine',
          activityType: 'inactivity_reminder_2',
          visibility: 'public',
          summary: 'Sent final customer inactivity reminder #2',
          createdAtIso: nowIso,
        });
      } else if (wf === 'pending' && stage === 2) {
        const nextCloseAt = new Date(
          nowMs + settings.inactivity.autoCloseAfterHours * 3_600_000,
        ).toISOString();
        const dedupeKey = `inact_3_${t.id}_${anchor}`;
        await sendSupportTemplateEmail(db, config, {
          templateKey: 'inactivity_auto_solved',
          ticketId: ticketCode,
          toEmail: t.sender_email,
          recipientName: t.sender_name,
          variables: {
            ticket_id: ticketCode,
            ticket_subject: t.subject,
            customer_name: t.sender_name,
            ticket_url: `${config.appUrl}/support/requests/${ticketCode}`,
          },
          dedupeKey,
          hook: options.mailerHooks?.onTemplateEmail,
        });

        await db.transaction(async (tx) => {
          await tx.execute(
            `UPDATE support_tickets
             SET workflow_status = 'solved',
                 status = 'resolved',
                 solved_at = $1,
                 solved_reason = 'inactivity_auto',
                 inactivity_stage = 3,
                 inactivity_next_run_at = $2,
                 updated_at = $1
             WHERE id = $3`,
            [nowIso, nextCloseAt, t.id],
          );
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
        });
        inactivityAutoSolved++;
      } else if (wf === 'solved' && t.solved_reason === 'inactivity_auto' && stage === 3) {
        const dedupeKey = `inact_4_${t.id}_${anchor}`;
        await sendSupportTemplateEmail(db, config, {
          templateKey: 'ticket_closed',
          ticketId: ticketCode,
          toEmail: t.sender_email,
          recipientName: t.sender_name,
          variables: {
            ticket_id: ticketCode,
            ticket_subject: t.subject,
            customer_name: t.sender_name,
            ticket_url: `${config.appUrl}/support/requests/${ticketCode}`,
          },
          dedupeKey,
          hook: options.mailerHooks?.onTemplateEmail,
        });

        await db.transaction(async (tx) => {
          await tx.execute(
            `UPDATE support_tickets
             SET workflow_status = 'closed',
                 status = 'closed',
                 closed_at = $1,
                 inactivity_stage = 4,
                 inactivity_next_run_at = NULL,
                 inactivity_stopped_reason = 'auto_closed',
                 updated_at = $1
             WHERE id = $2`,
            [nowIso, t.id],
          );
          await appendTicketActivity(tx, {
            ticketId: t.id,
            actorUserId: null,
            actorName: 'Automated Support Engine',
            activityType: 'inactivity_auto_closed',
            visibility: 'public',
            summary: 'Automatically closed 72h after inactivity auto-solve',
            createdAtIso: nowIso,
          });
        });
        inactivityAutoClosed++;
      } else {
        // Clear stale timer on tickets no longer eligible (e.g. manually solved/closed)
        await db.execute(
          `UPDATE support_tickets SET inactivity_next_run_at = NULL WHERE id = $1`,
          [t.id],
        );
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
         AND csat_cancelled = 0`,
      [nowIso],
    );

    for (const t of dueCsat) {
      const existingFeedback = await db.queryOne<{id: string}>(
        `SELECT id FROM support_csat_feedback WHERE ticket_id = $1`,
        [t.id],
      );
      if (existingFeedback) {
        await db.execute(`UPDATE support_tickets SET csat_sent_at = $1 WHERE id = $2`, [nowIso, t.id]);
        continue;
      }

      const ticketCode = t.ticket_code ?? t.id;
      const mail = await sendSupportTemplateEmail(db, config, {
        templateKey: 'csat_request',
        ticketId: ticketCode,
        toEmail: t.sender_email,
        recipientName: t.sender_name,
        variables: {
          ticket_id: ticketCode,
          ticket_subject: t.subject,
          customer_name: t.sender_name,
          csat_url: `${config.appUrl}/support/requests/${ticketCode}#csat`,
          ticket_url: `${config.appUrl}/support/requests/${ticketCode}`,
        },
        ctaLabel: 'Rate Support Experience',
        ctaUrl: `${config.appUrl}/support/requests/${ticketCode}#csat`,
        dedupeKey: `csat_${t.id}_${t.solved_at ?? ''}`,
        hook: options.mailerHooks?.onTemplateEmail,
      });

      await db.execute(`UPDATE support_tickets SET csat_sent_at = $1 WHERE id = $2`, [nowIso, t.id]);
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
  }

  // Evaluate time-based schedule_tick rules
  const scheduleRules = await db.queryAll<{id: string}>(
    `SELECT id FROM support_automation_rules WHERE is_enabled = 1 AND trigger_event = 'schedule_tick'`,
  );
  if (scheduleRules.length > 0) {
    const activeTickets = await db.queryAll<{id: string}>(
      `SELECT id FROM support_tickets WHERE workflow_status IN ('new', 'open', 'pending', 'on_hold') LIMIT 200`,
    );
    for (const t of activeTickets) {
      const res = await evaluateAutomationRulesForTicket(db, 'schedule_tick', t.id, nowMs);
      scheduleRulesEvaluated += res.executedRules.length;
    }
  }

  return {
    inactivityReminder1Sent,
    inactivityReminder2Sent,
    inactivityAutoSolved,
    inactivityAutoClosed,
    csatSent,
    scheduleRulesEvaluated,
  };
}
