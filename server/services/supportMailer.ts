import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {deliverEmail, escapeHtml, renderOfficialMapleEmail} from './mailer.ts';

export type SupportTemplateKey =
  | 'ticket_created'
  | 'agent_public_reply'
  | 'ticket_solved'
  | 'ticket_reopened'
  | 'ticket_closed'
  | 'ticket_assigned'
  | 'inactivity_reminder_1'
  | 'inactivity_reminder_2'
  | 'inactivity_auto_solved'
  | 'csat_request';

export interface SupportTemplateDispatchEvent {
  templateKey: SupportTemplateKey;
  ticketId: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  variables: Record<string, string>;
  dedupeKey?: string;
}

export type SupportTemplateHook = (
  event: SupportTemplateDispatchEvent,
) => Promise<{sent: boolean; provider?: 'smtp' | 'unconfigured'}> | {sent: boolean; provider?: 'smtp' | 'unconfigured'};

function interpolate(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : '';
  });
}

export async function sendSupportTemplateEmail(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    templateKey: SupportTemplateKey;
    ticketId: string;
    toEmail: string;
    recipientName: string;
    variables: Record<string, string>;
    ctaLabel?: string;
    ctaUrl?: string;
    dedupeKey?: string;
    hook?: SupportTemplateHook;
  },
): Promise<{status: 'sent' | 'preview' | 'failed' | 'skipped'; logId: string}> {
  const nowIso = new Date().toISOString();

  if (!params.toEmail || !params.toEmail.includes('@')) {
    const logId = `emlog_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.execute(
      `INSERT INTO support_email_logs (id, ticket_id, template_key, recipient_email, subject, status, provider, error_message, dedupe_key, created_at, sent_at)
       VALUES ($1, $2, $3, $4, $5, 'skipped', 'none', 'Missing recipient email', NULL, $6, NULL)`,
      [logId, params.ticketId, params.templateKey, params.toEmail || '', '', nowIso],
    );
    return {status: 'skipped', logId};
  }

  if (params.dedupeKey) {
    const existing = await db.queryOne<{id: string; status: string}>(
      `SELECT id, status FROM support_email_logs WHERE dedupe_key = $1`,
      [params.dedupeKey],
    );
    if (existing) {
      if (existing.status !== 'failed') {
        return {status: 'skipped', logId: existing.id};
      }
      await db.execute(
        `UPDATE support_email_logs SET dedupe_key = NULL WHERE id = $1 AND status = 'failed'`,
        [existing.id],
      );
    }
  }

  const tpl = await db.queryOne<{
    template_key: string;
    name: string;
    subject_template: string;
    body_template: string;
    is_enabled: number | boolean;
  }>(
    `SELECT template_key, name, subject_template, body_template, is_enabled
     FROM support_email_templates
     WHERE template_key = $1`,
    [params.templateKey],
  );

  if (tpl && tpl.is_enabled !== 1 && tpl.is_enabled !== true) {
    const logId = `emlog_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.execute(
      `INSERT INTO support_email_logs (id, ticket_id, template_key, recipient_email, subject, status, provider, error_message, dedupe_key, created_at, sent_at)
       VALUES ($1, $2, $3, $4, $5, 'skipped', 'none', 'Template disabled in Admin Panel', NULL, $6, NULL)`,
      [logId, params.ticketId, params.templateKey, params.toEmail, tpl.name, nowIso],
    );
    return {status: 'skipped', logId};
  }

  const subjectTpl = tpl?.subject_template ?? `[Maple Support · {{ticket_id}}] Update`;
  const bodyTpl = tpl?.body_template ?? `Hello {{customer_name}},\n\nThere is an update on your ticket {{ticket_id}}.`;

  const subject = interpolate(subjectTpl, params.variables);
  const bodyText = interpolate(bodyTpl, params.variables);
  const safeBodyHtml = escapeHtml(bodyText).replaceAll('\n', '<br />');
  const logId = `emlog_${crypto.randomUUID().replace(/-/g, '')}`;

  const claimResult = await db.execute(
    `INSERT INTO support_email_logs (
      id, ticket_id, template_key, recipient_email, subject, status, provider, error_message, dedupe_key, created_at, sent_at
    ) VALUES ($1, $2, $3, $4, $5, 'queued', $6, NULL, $7, $8, NULL)
    ON CONFLICT DO NOTHING`,
    [
      logId,
      params.ticketId,
      params.templateKey,
      params.toEmail,
      subject.slice(0, 300),
      config.email.provider,
      params.dedupeKey ?? null,
      nowIso,
    ],
  );

  if (params.dedupeKey && claimResult.rowCount === 0) {
    const winningRow = await db.queryOne<{id: string}>(
      `SELECT id FROM support_email_logs WHERE dedupe_key = $1`,
      [params.dedupeKey],
    );
    return {status: 'skipped', logId: winningRow?.id ?? ''};
  }

  let status: 'sent' | 'preview' | 'failed' = 'preview';
  let provider = config.email.provider;
  let errorMessage: string | null = null;
  let sentAt: string | null = null;

  try {
    if (params.hook) {
      const hookResult = await params.hook({
        templateKey: params.templateKey,
        ticketId: params.ticketId,
        toEmail: params.toEmail,
        subject,
        bodyText,
        variables: params.variables,
        dedupeKey: params.dedupeKey,
      });
      status = hookResult.sent ? 'sent' : 'preview';
      provider = hookResult.provider ?? 'smtp';
      if (hookResult.sent) sentAt = new Date().toISOString();
    } else {
      const mailRes = await deliverEmail(config, {
        to: params.toEmail,
        replyTo: config.email.supportInbox,
        subject,
        text: bodyText,
        previewUrl: params.ctaUrl ?? `${config.appUrl}/support/requests/${encodeURIComponent(params.ticketId)}`,
        html: renderOfficialMapleEmail({
          categoryLabel: `${tpl?.name ?? 'Maple Support'} · ${params.ticketId}`,
          headline: subject,
          greetingName: params.recipientName,
          introParagraph: `Ticket update from Maple Support (${params.ticketId}).`,
          detailBlockHtml: `<div style="margin:0 0 18px 0;padding:16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:14px;line-height:1.65;color:#1E293B;">${safeBodyHtml}</div>`,
          ctaLabel: params.ctaLabel ?? 'View Ticket in Maple Support',
          ctaUrl: params.ctaUrl ?? `${config.appUrl}/support/requests/${encodeURIComponent(params.ticketId)}`,
          securityNotice: 'You can reply directly in the Maple Help Center or reply to this email thread.',
        }),
      });
      provider = mailRes.provider;
      status = mailRes.sent ? 'sent' : 'preview';
      if (mailRes.sent) sentAt = new Date().toISOString();
    }
  } catch (err) {
    status = 'failed';
    errorMessage = err instanceof Error ? err.message.slice(0, 500) : 'Email delivery error';
  }

  if (status === 'failed') {
    await db.execute(
      `UPDATE support_email_logs
       SET status = 'failed',
           provider = $1,
           error_message = $2,
           dedupe_key = NULL
       WHERE id = $3`,
      [provider, errorMessage, logId],
    );
  } else {
    await db.execute(
      `UPDATE support_email_logs
       SET status = $1,
           provider = $2,
           error_message = NULL,
           sent_at = $3
       WHERE id = $4`,
      [status, provider, sentAt, logId],
    );
  }

  return {status, logId};
}
