import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  buildSupportReplyGrayBoxHtml,
  deliverEmail,
  escapeHtml,
  extractFirstName,
  formatEmailReplyTimestamp,
  renderMapleCtaButtonHtml,
  renderOfficialMapleEmail,
  resolveSafeAssetOrHttpUrl,
  stripLeadingAt,
} from './mailer.ts';
import type {EmailInlineAttachment} from './mailer.ts';
import {renderRestrictedReplyEmailHtml} from '../../shared/supportReplyFormat.ts';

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

const BUTTON_TOKEN_REGEX = /\{\{\s*(?:button|action_button)\s*\}\}/g;
const BUTTON_TOKEN_SENTINEL = '__MAPLE_CTA_BUTTON_SLOT__';
const LAST_COMMENT_TOKEN_REGEX = /\{\{\s*(?:last_comment|reply_message)\s*\}\}/;
const LAST_COMMENT_TOKEN_GLOBAL_REGEX = /\{\{\s*(?:last_comment|reply_message)\s*\}\}/g;
const LAST_COMMENT_SENTINEL = '__MAPLE_LAST_COMMENT_SLOT__';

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
  inlineButtonHtml?: string,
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
      if (inlineButtonHtml && block === BUTTON_TOKEN_SENTINEL) {
        return inlineButtonHtml;
      }
      const marginBottom = index === blocks.length - 1 ? lastMarginBottomPx : 14;
      let html = escapeHtml(block).replaceAll('\n', '<br />');
      if (index === 0 && safeHighlight && /^(?:hello|hi|hey|dear)\s+/i.test(block) && html.includes(safeHighlight)) {
        html = html.replace(safeHighlight, `<strong style="color:#0F172A;">${safeHighlight}</strong>`);
      }
      if (inlineButtonHtml && html.includes(BUTTON_TOKEN_SENTINEL)) {
        const parts = html.split(BUTTON_TOKEN_SENTINEL);
        return parts
          .map((part, pIdx) => {
            const pHtml = part.trim()
              ? `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">${part.replace(/^(?:<br \/>)+|(?:<br \/>)+$/g, '')}</p>`
              : '';
            return pIdx < parts.length - 1 ? `${pHtml}\n${inlineButtonHtml}` : pHtml;
          })
          .filter(Boolean)
          .join('\n');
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

function absolutizeIconUrl(rawUrl: string | null | undefined, appBase: string): string | null {
  const safe = resolveSafeAssetOrHttpUrl(rawUrl);
  if (!safe) return null;
  if (safe.startsWith('/') && !safe.startsWith('//')) {
    return `${appBase}${safe}`;
  }
  return safe;
}

async function resolveInlineAgentIconAttachment(
  db: MapleDatabase,
  iconUrlOrId: string | null | undefined,
): Promise<{cidUrl: string; attachment: EmailInlineAttachment} | null> {
  if (!iconUrlOrId) return null;
  const iconMatch = iconUrlOrId.match(/\/api\/v1\/support\/icons\/([^/?#]+)\/image/);
  const iconId = iconMatch
    ? decodeURIComponent(iconMatch[1])
    : iconUrlOrId.startsWith('icon_')
      ? iconUrlOrId
      : null;

  let localAssetPathHint: string | null = null;
  if (iconId) {
    const row = await db
      .queryOne<{mime_type: string; content_base64: string | null; image_url: string | null}>(
        `SELECT mime_type, content_base64, image_url FROM support_agent_icons WHERE id = $1`,
        [iconId],
      )
      .catch(() => null);
    if (row?.content_base64) {
      const buf = Buffer.from(row.content_base64, 'base64');
      if (buf.length > 0) {
        const ext =
          row.mime_type === 'image/jpeg'
            ? 'jpg'
            : row.mime_type === 'image/webp'
              ? 'webp'
              : row.mime_type === 'image/gif'
                ? 'gif'
                : 'png';
        const cid = 'maple-agent-icon@mapleclient.net';
        return {
          cidUrl: `cid:${cid}`,
          attachment: {
            filename: `agent-icon.${ext}`,
            content: buf,
            cid,
            contentType: row.mime_type || 'image/png',
          },
        };
      }
    }
    if (row?.image_url) {
      localAssetPathHint = row.image_url;
    }
  } else {
    localAssetPathHint = iconUrlOrId;
  }

  if (localAssetPathHint) {
    const assetMatch = localAssetPathHint.match(/\/assets\/aistudio\/([a-zA-Z0-9._-]+\.(?:png|jpg|jpeg|webp|gif))/i);
    if (assetMatch) {
      const safeFile = path.basename(assetMatch[1]);
      const fullPath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', safeFile);
      const rootDir = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
      if (fullPath.startsWith(rootDir + path.sep) && fs.existsSync(fullPath)) {
        const buf = fs.readFileSync(fullPath);
        if (buf.length > 0) {
          const lower = safeFile.toLowerCase();
          const mimeType = lower.endsWith('.webp')
            ? 'image/webp'
            : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
              ? 'image/jpeg'
              : lower.endsWith('.gif')
                ? 'image/gif'
                : 'image/png';
          const cid = 'maple-agent-icon@mapleclient.net';
          return {
            cidUrl: `cid:${cid}`,
            attachment: {
              filename: safeFile,
              content: buf,
              cid,
              contentType: mimeType,
            },
          };
        }
      }
    }
  }

  return null;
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
  errorMessage?: string;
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

  const appBase = config.appUrl.replace(/\/+$/, '');
  const cleanRecipientName = stripLeadingAt(params.recipientName);
  const cleanAgentName = stripLeadingAt(params.variables.agent_name ?? '');
  const agentFirstName = extractFirstName(params.variables.agent_first_name || cleanAgentName);
  const replyTime = (params.variables.reply_time ?? '').trim() || formatEmailReplyTimestamp(nowIso);

  const resolvedLastComment = (
    params.variables.last_comment ??
    params.variables.reply_message ??
    ''
  )
    .replace(/\r\n/g, '\n')
    .trim();

  const effectiveVariables: Record<string, string> = {
    ...params.variables,
    customer_name: stripLeadingAt(params.variables.customer_name || cleanRecipientName),
    ...(cleanAgentName ? {agent_name: cleanAgentName, agent_first_name: agentFirstName} : {agent_first_name: agentFirstName}),
    reply_time: replyTime,
    last_comment: resolvedLastComment,
    reply_message: resolvedLastComment,
  };
  if (typeof effectiveVariables.support_team !== 'string' || !effectiveVariables.support_team.trim()) {
    effectiveVariables.support_team = await resolveSupportTeamName(db, params.ticketId);
  }

  const defaultTicketUrl = `${appBase}/support/requests/${encodeURIComponent(toTicketSlug(params.ticketId))}`;
  const ctaLabel = params.ctaLabel ?? 'View Ticket in Maple Support';
  const ctaUrl = sanitizeCtaUrl(params.ctaUrl ?? effectiveVariables.ticket_url, defaultTicketUrl);
  const ctaButtonHtml = renderMapleCtaButtonHtml(ctaLabel, ctaUrl);
  const hasInlineButtonPlaceholder = BUTTON_TOKEN_REGEX.test(bodyTpl);
  BUTTON_TOKEN_REGEX.lastIndex = 0;

  // Populate button/action_button variables for interpolation in editable sections
  effectiveVariables.button = BUTTON_TOKEN_SENTINEL;
  effectiveVariables.action_button = BUTTON_TOKEN_SENTINEL;

  const subject = interpolate(subjectTpl, effectiveVariables);
  const isReplyTemplate = params.templateKey === 'agent_public_reply';

  const previewAgentIconUrl = absolutizeIconUrl(effectiveVariables.agent_icon_url, appBase);
  const inlineIconData = await resolveInlineAgentIconAttachment(
    db,
    effectiveVariables.agent_icon_id || effectiveVariables.agent_icon_url,
  );

  let introParagraph = `Here is the latest update on your Maple Support ticket (${params.ticketId}).`;
  let bodyText: string;
  let detailBlockHtml: string;
  let customBodyAboveHtml: string | undefined;
  let afterDetailHtml: string | undefined;
  let omitBottomCta = false;

  if (isReplyTemplate) {
    const rawReply = resolvedLastComment;
    const replyMarkerMatch = LAST_COMMENT_TOKEN_REGEX.exec(bodyTpl);

    let aboveText = '';
    let belowText = '';
    if (
      bodyTpl.trim() === '{{last_comment}}' ||
      bodyTpl.trim() === '{{reply_message}}' ||
      !replyMarkerMatch
    ) {
      aboveText = `Hello ${cleanRecipientName},\n\nYou have a new reply on your ticket (${params.ticketId}):`;
    } else {
      const aboveRaw = bodyTpl.slice(0, replyMarkerMatch.index).replace(BUTTON_TOKEN_REGEX, '');
      BUTTON_TOKEN_REGEX.lastIndex = 0;
      const belowRaw = bodyTpl
        .slice(replyMarkerMatch.index + replyMarkerMatch[0].length)
        .replace(LAST_COMMENT_TOKEN_GLOBAL_REGEX, '')
        .replace(BUTTON_TOKEN_REGEX, '');
      BUTTON_TOKEN_REGEX.lastIndex = 0;
      aboveText = interpolate(aboveRaw, effectiveVariables)
        .replaceAll(BUTTON_TOKEN_SENTINEL, '')
        .replace(/\r\n/g, '\n')
        .trim();
      belowText = interpolate(belowRaw, effectiveVariables)
        .replaceAll(BUTTON_TOKEN_SENTINEL, '')
        .replace(/\r\n/g, '\n')
        .trim();
    }

    // Reply emails are compact and never contain CTA buttons.
    omitBottomCta = true;

    customBodyAboveHtml = aboveText
      ? renderEditableParagraphsHtml(aboveText, cleanRecipientName, 14, undefined)
      : '';
    afterDetailHtml = belowText
      ? renderEditableParagraphsHtml(belowText, undefined, 14, undefined)
      : undefined;

    detailBlockHtml = buildSupportReplyGrayBoxHtml({
      agentName: cleanAgentName || 'Maple Support',
      agentFirstName,
      teamName: effectiveVariables.support_team,
      replyTime,
      agentIconUrl: previewAgentIconUrl,
      replyMessage: rawReply,
    });

    const abovePlain = aboveText.replaceAll(BUTTON_TOKEN_SENTINEL, '').trim();
    const belowPlain = belowText.replaceAll(BUTTON_TOKEN_SENTINEL, '').trim();
    bodyText = [
      ...(abovePlain ? [abovePlain, ''] : []),
      `— ${agentFirstName} (${effectiveVariables.support_team}) · ${replyTime}`,
      '',
      rawReply,
      ...(belowPlain ? ['', belowPlain] : []),
    ].join('\n');
  } else {
    const hasLastCommentPlaceholder = LAST_COMMENT_TOKEN_REGEX.test(bodyTpl);
    const tplWithCommentSentinel = hasLastCommentPlaceholder
      ? bodyTpl.replace(LAST_COMMENT_TOKEN_GLOBAL_REGEX, LAST_COMMENT_SENTINEL)
      : bodyTpl;
    const interpolatedRaw = interpolate(tplWithCommentSentinel, effectiveVariables)
      .replace(/\r\n/g, '\n')
      .trim();
    const boxRaw = stripLeadingGreeting(interpolatedRaw) || interpolatedRaw;

    const renderLastCommentBlockHtml = (): string => {
      if (!resolvedLastComment) return '';
      const authorLabel = cleanAgentName
        ? `${extractFirstName(cleanAgentName)} (${effectiveVariables.support_team})`
        : cleanRecipientName || 'Customer';
      const safeAuthor = escapeHtml(authorLabel);
      const safeCommentTime = escapeHtml(replyTime);
      const formattedCommentHtml = renderRestrictedReplyEmailHtml(resolvedLastComment);
      return `<div data-maple-last-comment-box="true" style="margin:14px 0 18px 0;padding:16px 18px;background-color:#F3F4F6;border:1px solid #E5E7EB;border-radius:12px;font-size:14px;line-height:1.65;color:#1C1917;overflow:hidden;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 10px 0;padding-bottom:10px;border-bottom:1px solid #E2E5EA;table-layout:fixed;">
    <tr>
      <td valign="middle" style="padding:0;vertical-align:middle;word-wrap:break-word;overflow-wrap:anywhere;">
        <span style="display:block;font-size:12px;font-weight:700;color:#0F172A;line-height:1.35;">${safeAuthor} <span style="font-weight:500;color:#78716C;">&middot; Last Comment</span></span>
        <span style="display:block;font-size:11px;line-height:1.35;color:#78716C;margin-top:2px;">${safeCommentTime}</span>
      </td>
    </tr>
  </table>
  ${formattedCommentHtml}
</div>`;
    };

    const renderSegmentHtml = (seg: string): string => {
      if (!seg.includes(LAST_COMMENT_SENTINEL)) {
        const cleanSeg = seg.trim();
        return cleanSeg
          ? `<div style="margin:0 0 16px 0;padding:18px 20px;background-color:#FAF8F6;border:1px solid #EAE3DC;border-radius:12px;font-size:14px;line-height:1.65;color:#1C1917;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(cleanSeg).replaceAll('\n', '<br />')}</div>`
          : '';
      }
      const commentParts = seg.split(LAST_COMMENT_SENTINEL);
      const commentBoxHtml = renderLastCommentBlockHtml();
      return commentParts
        .map((cp, ci) => {
          const cleanCp = cp.trim();
          const textHtml = cleanCp
            ? `<div style="margin:0 0 16px 0;padding:18px 20px;background-color:#FAF8F6;border:1px solid #EAE3DC;border-radius:12px;font-size:14px;line-height:1.65;color:#1C1917;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(cleanCp).replaceAll('\n', '<br />')}</div>`
            : '';
          return ci < commentParts.length - 1 ? `${textHtml}\n${commentBoxHtml}` : textHtml;
        })
        .filter(Boolean)
        .join('\n');
    };

    if (hasInlineButtonPlaceholder) {
      omitBottomCta = true;
      const parts = boxRaw.split(BUTTON_TOKEN_SENTINEL);
      detailBlockHtml = parts
        .map((segment, idx) => {
          const segHtml = renderSegmentHtml(segment);
          return idx < parts.length - 1 ? `${segHtml}\n${ctaButtonHtml}` : segHtml;
        })
        .filter(Boolean)
        .join('\n');
    } else {
      detailBlockHtml = renderSegmentHtml(boxRaw);
    }
    bodyText = interpolatedRaw
      .replaceAll(LAST_COMMENT_SENTINEL, resolvedLastComment)
      .replaceAll(BUTTON_TOKEN_SENTINEL, `${ctaLabel}: ${ctaUrl}`);
  }

  const hasDuplicateReplyClosing =
    isReplyTemplate && Boolean(afterDetailHtml) && /Reply directly to this email/i.test(afterDetailHtml ?? '');

  const renderedHtml = renderOfficialMapleEmail({
    logoUrl: `${appBase}/apple-touch-icon.png`,
    categoryLabel: `Support Ticket · ${params.ticketId}`,
    headline: subject,
    greetingName: cleanRecipientName,
    introParagraph,
    customBodyAboveHtml,
    detailBlockHtml,
    afterDetailHtml,
    ctaLabel: isReplyTemplate ? undefined : ctaLabel,
    ctaUrl: isReplyTemplate ? undefined : ctaUrl,
    omitBottomCta,
    compact: isReplyTemplate,
    showReplyAboveLine: true,
    securityNotice: isReplyTemplate
      ? hasDuplicateReplyClosing
        ? ''
        : 'Reply directly to this email if you need anything else.'
      : 'You can reply directly in Maple Support or reply to this email thread if you need additional help.',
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
      let smtpHtml = renderedHtml;
      const inlineAttachments: EmailInlineAttachment[] = [];
      if (inlineIconData && previewAgentIconUrl && smtpHtml.includes(previewAgentIconUrl)) {
        smtpHtml = smtpHtml.replaceAll(previewAgentIconUrl, inlineIconData.cidUrl);
        inlineAttachments.push(inlineIconData.attachment);
      }
      const mailRes = await deliverEmail(config, {
        to: params.toEmail,
        replyTo: config.email.supportInbox,
        subject,
        text: bodyText,
        previewUrl: ctaUrl,
        html: smtpHtml,
        inlineAttachments,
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

  return {
    status,
    logId,
    subject,
    html: renderedHtml,
    text: bodyText,
    ...(errorMessage ? {errorMessage} : {}),
  };
}
