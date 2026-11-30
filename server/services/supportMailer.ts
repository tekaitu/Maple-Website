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
  html?: string;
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

function toTicketSlug(ticketId: string): string {
  const cleaned = ticketId.trim().replace(/^#/, '');
  return cleaned || ticketId.trim();
}

function sanitizeCtaUrl(raw: string | undefined, fallback: string): string {
  const candidate = (raw ?? '').trim();
  if (candidate && !/[\s<>"'`]/.test(candidate) && (/^https?:\/\//i.test(candidate) || /^\/[^/]/.test(candidate))) {
    return candidate;
  }
  return fallback;
}

function stripLeadingGreeting(text: string): string {
  return text.replace(/^\s*(?:hello|hi)\s+[^\r\n,]{1,100},?\s*\r?\n+/i, '').trim();
}

function renderEditableParagraphsHtml(
  text: string,
  highlightName?: string,
  lastMarginBottomPx = 20,
): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const safeHighlight = highlightName ? escapeHtml(highlightName) : '';

  return blocks
    .map((block, index) => {
      const marginBottom = index === blocks.length - 1 ? lastMarginBottomPx : 14;
      let html = escapeHtml(block).replaceAll('\n', '<br />');
      if (index === 0 && safeHighlight && /^(?:hello|hi|hey|dear)\s+/i.test(block) && html.includes(safeHighlight)) {
        html = html.replace(safeHighlight, `<strong style="color:#0F172A;">${safeHighlight}</strong>`);
      }
      return `<p style="margin:0 0 ${marginBottom}px 0;font-size:15px;line-height:1.6;color:#334155;">${html}</p>`;
    })
    .join('\n');
}

async function resolveSupportTeamName(db: MapleDatabase, ticketId: string): Promise<string> {
  const row = await db.queryOne<{team_name: string | null}>(
    `SELECT tm.name AS team_name
     FROM support_tickets tk
     LEFT JOIN support_teams tm ON tm.id = tk.assigned_team_id
     WHERE tk.ticket_code = $1 OR tk.id = $1
     LIMIT 1`,
    [ticketId],
  );
  const name = row?.team_name?.trim();
  return name || 'Maple Support';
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
    subjectOverride?: string;
    bodyOverride?: string;
    hook?: SupportTemplateHook;
  },
): Promise<{
  status: 'sent' | 'preview' | 'failed' | 'skipped';
  logId: string;
  subject: string;
  html: string;
  text: string;
}> {
  const nowIso = new Date().toISOString();

  if (!params.toEmail || !params.toEmail.includes('@')) {
    const logId = `emlog_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.execute(
      `INSERT INTO support_email_logs (id, ticket_id, template_key, recipient_email, subject, status, provider, error_message, dedupe_key, created_at, sent_at)
       VALUES ($1, $2, $3, $4, $5, 'skipped', 'none', 'Missing recipient email', NULL, $6, NULL)`,
      [logId, params.ticketId, params.templateKey, params.toEmail || '', '', nowIso],
    );
    return {status: 'skipped', logId, subject: '', html: '', text: ''};
  }

  if (params.dedupeKey) {
    const existing = await db.queryOne<{id: string; status: string}>(
      `SELECT id, status FROM support_email_logs WHERE dedupe_key = $1`,
      [params.dedupeKey],
    );
    if (existing) {
      if (existing.status !== 'failed') {
        return {status: 'skipped', logId: existing.id, subject: '', html: '', text: ''};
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
    return {status: 'skipped', logId, subject: tpl.name, html: '', text: ''};
  }

  const subjectTpl =
    typeof params.subjectOverride === 'string' && params.subjectOverride.trim()
      ? params.subjectOverride
      : tpl?.subject_template ?? `[Maple Support · {{ticket_id}}] Update`;
  const bodyTpl =
    typeof params.bodyOverride === 'string' && params.bodyOverride.trim()
      ? params.bodyOverride
      : tpl?.body_template ?? `Hello {{customer_name}},\n\nThere is an update on your ticket {{ticket_id}}.`;

  const effectiveVariables: Record<string, string> = {...params.variables};
  if (typeof effectiveVariables.support_team !== 'string' || !effectiveVariables.support_team.trim()) {
    effectiveVariables.support_team = await resolveSupportTeamName(db, params.ticketId);
  }

  const subject = interpolate(subjectTpl, effectiveVariables);
  const appBase = config.appUrl.replace(/\/+$/, '');
  const defaultTicketUrl = `${appBase}/support/requests/${encodeURIComponent(toTicketSlug(params.ticketId))}`;
  const ctaLabel = params.ctaLabel ?? 'View Ticket in Maple Support';
  const ctaUrl = sanitizeCtaUrl(params.ctaUrl ?? effectiveVariables.ticket_url, defaultTicketUrl);

  const isReplyTemplate =
    params.templateKey === 'agent_public_reply' ||
    (/\{\{\s*reply_message\s*\}\}/.test(bodyTpl) && typeof effectiveVariables.reply_message === 'string');

  let introParagraph = `Here is the latest update on your Maple Support ticket (${params.ticketId}).`;
  let bodyText: string;
  let detailBlockHtml: string;
  let customBodyAboveHtml: string | undefined;
  let afterDetailHtml: string | undefined;

  if (isReplyTemplate) {
    const rawReply = (effectiveVariables.reply_message ?? '').replace(/\r\n/g, '\n').trim();
    const agentName = (effectiveVariables.agent_name ?? '').trim();
    const replyMarkerMatch = /\{\{\s*reply_message\s*\}\}/.exec(bodyTpl);

    let aboveText = '';
    let belowText = '';
    if (bodyTpl.trim() === '{{reply_message}}' || !replyMarkerMatch) {
      const defaultIntro = agentName
        ? `Your support request (${params.ticketId}) has received a new reply from ${agentName} on Maple Support.`
        : `Your support request (${params.ticketId}) has received a new reply from our support team.`;
      aboveText = `Hello ${params.recipientName},\n\n${defaultIntro}`;
    } else {
      const aboveRaw = bodyTpl.slice(0, replyMarkerMatch.index);
      const belowRaw = bodyTpl
        .slice(replyMarkerMatch.index + replyMarkerMatch[0].length)
        .replace(/\{\{\s*reply_message\s*\}\}/g, '');
      aboveText = interpolate(aboveRaw, effectiveVariables).replace(/\r\n/g, '\n').trim();
      belowText = interpolate(belowRaw, effectiveVariables).replace(/\r\n/g, '\n').trim();
    }

    customBodyAboveHtml = aboveText
      ? renderEditableParagraphsHtml(aboveText, params.recipientName, 20)
      : '';
    afterDetailHtml = belowText
      ? renderEditableParagraphsHtml(belowText, undefined, 20)
      : undefined;

    const safeReplyHtml = escapeHtml(rawReply).replaceAll('\n', '<br />');
    detailBlockHtml = `<div data-maple-reply-box="true" style="margin:0 0 22px 0;padding:16px 18px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:14px;line-height:1.65;color:#1E293B;">${safeReplyHtml}</div>`;
    bodyText = [
      ...(aboveText ? [aboveText, ''] : []),
      rawReply,
      ...(belowText ? ['', belowText] : []),
      '',
      `${ctaLabel}: ${ctaUrl}`,
    ].join('\n');
  } else {
    bodyText = interpolate(bodyTpl, effectiveVariables).replace(/\r\n/g, '\n').trim();
    const boxText = stripLeadingGreeting(bodyText) || bodyText;
    const safeBoxHtml = escapeHtml(boxText).replaceAll('\n', '<br />');
    detailBlockHtml = `<div style="margin:0 0 22px 0;padding:16px 18px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:14px;line-height:1.65;color:#1E293B;">${safeBoxHtml}</div>`;
  }

  const renderedHtml = renderOfficialMapleEmail({
    logoUrl: `${appBase}/favicon-64x64.png`,
    categoryLabel: `Support Ticket · ${params.ticketId}`,
    headline: subject,
    greetingName: params.recipientName,
    introParagraph,
    customBodyAboveHtml,
    detailBlockHtml,
    afterDetailHtml,
    ctaLabel,
    ctaUrl,
    securityNotice: 'You can reply directly in Maple Support or reply to this email thread if you need additional help.',
  });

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
    return {status: 'skipped', logId: winningRow?.id ?? '', subject, html: renderedHtml, text: bodyText};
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
        html: renderedHtml,
        variables: effectiveVariables,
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
        previewUrl: ctaUrl,
        html: renderedHtml,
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

  return {status, logId, subject, html: renderedHtml, text: bodyText};
}
