import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type {ServerConfig} from '../config/env.ts';

export interface EmailSendResult {
  sent: boolean;
  provider: 'smtp' | 'unconfigured';
  devPreviewUrl?: string;
}

export interface EmailInlineAttachment {
  filename: string;
  content: Buffer;
  cid: string;
  contentType?: string;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function stripLeadingAt(value: string): string {
  return value.trim().replace(/^@+/, '');
}

export function extractFirstName(fullName: string): string {
  const clean = stripLeadingAt(fullName);
  if (!clean) return 'Maple';
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  return parts[0] || clean;
}

export function formatEmailReplyTimestamp(isoOrDate?: string | Date | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  const target = Number.isNaN(d.getTime()) ? new Date() : d;
  const formatted = target.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  return `${formatted} UTC`;
}

export function resolveSafeAssetOrHttpUrl(rawUrl?: string | null): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || /[\s<>"'`]/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed) || /^\/[^/]/.test(trimmed) || /^cid:/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function renderMapleCtaButtonHtml(ctaLabel: string, ctaUrl: string): string {
  const safeCtaLabel = escapeHtml(ctaLabel);
  const safeCtaUrl = escapeHtml(ctaUrl);
  if (!safeCtaLabel || !safeCtaUrl) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px 0;">
    <tr>
      <td style="border-radius:10px;background-color:#E25303;">
        <a href="${safeCtaUrl}" target="_blank" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">
          ${safeCtaLabel}
        </a>
      </td>
    </tr>
  </table>`;
}

export function buildSupportReplyGrayBoxHtml(params: {
  agentName: string;
  agentFirstName?: string;
  teamName?: string | null;
  replyTime?: string;
  agentIconUrl?: string | null;
  replyMessage: string;
}): string {
  const firstName = extractFirstName(params.agentFirstName || params.agentName);
  const safeFirstName = escapeHtml(firstName);
  const teamLabel = (params.teamName ?? '').trim() || 'Maple Support';
  const safeTeamName = escapeHtml(teamLabel);
  const safeTime = escapeHtml((params.replyTime ?? '').trim() || formatEmailReplyTimestamp());
  const safeIconUrl = resolveSafeAssetOrHttpUrl(params.agentIconUrl);
  const initial = escapeHtml(firstName.slice(0, 1).toUpperCase() || 'M');
  const cleanReply = params.replyMessage.replace(/\r\n/g, '\n').trim();
  const safeReplyHtml = escapeHtml(cleanReply).replaceAll('\n', '<br />');

  const avatarCellHtml = safeIconUrl
    ? `<img src="${escapeHtml(safeIconUrl)}" alt="${safeFirstName}" width="32" height="32" style="display:block;width:32px;height:32px;border-radius:8px;object-fit:cover;border:1px solid #CBD5E1;" />`
    : `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" valign="middle" style="width:32px;height:32px;border-radius:8px;background-color:#E25303;color:#FFFFFF;font-weight:800;font-size:13px;">${initial}</td></tr></table>`;

  return `<div data-maple-reply-box="true" style="margin:0 0 14px 0;padding:14px 16px;background-color:#F3F4F6;border:1px solid #E5E7EB;border-radius:10px;font-size:14px;line-height:1.6;color:#1E293B;overflow:hidden;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
  <p style="margin:0;font-size:14px;line-height:1.6;color:#1E293B;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">${safeReplyHtml}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:12px 0 0 0;padding-top:10px;border-top:1px solid #E2E8F0;table-layout:fixed;">
    <tr>
      <td valign="middle" style="width:40px;padding:0;vertical-align:middle;">${avatarCellHtml}</td>
      <td valign="middle" style="padding:0;vertical-align:middle;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
        <span style="display:block;font-size:13px;line-height:1.3;color:#0F172A;"><strong style="color:#0F172A;">${safeFirstName}</strong> <span style="font-weight:400;color:#475569;">(${safeTeamName})</span></span>
        <span style="display:block;font-size:11px;line-height:1.3;color:#64748B;margin-top:2px;">${safeTime}</span>
      </td>
    </tr>
  </table>
</div>`;
}

function resolveSafeLogoUrl(logoUrl?: string): string {
  const resolved = resolveSafeAssetOrHttpUrl(logoUrl);
  return resolved ?? '/assets/aistudio/cirrus-logo.png';
}

function resolveLogoAssetPath(): string | null {
  try {
    const primary = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'cirrus-logo.png');
    if (fs.existsSync(primary)) return primary;
    const fallback = path.resolve(process.cwd(), 'public', 'favicon-64x64.png');
    return fs.existsSync(fallback) ? fallback : null;
  } catch {
    return null;
  }
}

let smtpDevAuthBackoffUntilMs = 0;

function isSmtpAuthFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as {code?: unknown; responseCode?: unknown; message?: unknown; response?: unknown};
  if (record.code === 'EAUTH' || record.responseCode === 535) return true;
  const combined = `${String(record.message ?? '')} ${String(record.response ?? '')}`;
  return /535\b|authentication failed|password_mismatch|invalid login/i.test(combined);
}

export function resetDevSmtpAuthBackoffForTests(): void {
  smtpDevAuthBackoffUntilMs = 0;
}

export async function deliverEmail(
  config: ServerConfig,
  params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    previewUrl: string;
    replyTo?: string;
    inlineAttachments?: EmailInlineAttachment[];
  },
  deps?: {
    createTransport?: typeof nodemailer.createTransport;
  },
): Promise<EmailSendResult> {
  const canFallbackToDevPreview =
    config.email.allowDevPreview && !config.isProduction && config.nodeEnv !== 'test';

  // Deliver exclusively via configured SMTP server (Private Email, Gmail SMTP, or custom SMTP).
  if (config.email.smtpHost) {
    if (canFallbackToDevPreview && Date.now() < smtpDevAuthBackoffUntilMs) {
      return {
        sent: false,
        provider: 'unconfigured',
        devPreviewUrl: params.previewUrl,
      };
    }

    const requiresSmtpAuth =
      config.email.smtpHost === 'mail.privateemail.com' ||
      config.email.smtpHost === 'smtp.gmail.com' ||
      Boolean(config.email.smtpUser);

    if (requiresSmtpAuth && (!config.email.smtpUser || !config.email.smtpPass)) {
      console.warn(
        `[Maple Mailer] SMTP_HOST is set to ${config.email.smtpHost}, but SMTP_USER or SMTP_PASS is missing.`,
      );
      return {
        sent: false,
        provider: 'unconfigured',
      };
    }

    const createTransportFn = deps?.createTransport ?? nodemailer.createTransport;
    const transporter = createTransportFn({
      host: config.email.smtpHost,
      port: config.email.smtpPort,
      secure: config.email.smtpSecure,
      requireTLS: !config.email.smtpSecure && config.email.smtpPort === 587,
      auth:
        config.email.smtpUser && config.email.smtpPass
          ? {user: config.email.smtpUser, pass: config.email.smtpPass}
          : undefined,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });

    const logoAssetPath = resolveLogoAssetPath();
    let htmlToSend = params.html;
    const attachments: {
      filename: string;
      path?: string;
      content?: Buffer;
      contentType?: string;
      cid: string;
      contentDisposition: 'inline';
    }[] = [];

    if (
      logoAssetPath &&
      (htmlToSend.includes('cirrus-logo.png') || htmlToSend.includes('favicon-64x64.png'))
    ) {
      htmlToSend = htmlToSend
        .replace(
          /src="(?:https?:\/\/[^"]*)?\/assets\/aistudio\/cirrus-logo\.png"/gi,
          'src="cid:maple-logo@mapleclient.net"',
        )
        .replace(
          /src="(?:https?:\/\/[^"]*)?\/favicon-64x64\.png"/gi,
          'src="cid:maple-logo@mapleclient.net"',
        );
      attachments.push({
        filename: 'maple-logo.png',
        path: logoAssetPath,
        cid: 'maple-logo@mapleclient.net',
        contentDisposition: 'inline',
      });
    }

    if (params.inlineAttachments && params.inlineAttachments.length > 0) {
      for (const att of params.inlineAttachments) {
        attachments.push({
          filename: att.filename,
          content: att.content,
          contentType: att.contentType,
          cid: att.cid,
          contentDisposition: 'inline',
        });
      }
    }

    try {
      await transporter.sendMail({
        from: config.email.from,
        to: params.to,
        replyTo: params.replyTo,
        subject: params.subject,
        text: params.text,
        html: htmlToSend,
        attachments: attachments.length > 0 ? attachments : undefined,
      });
      return {sent: true, provider: 'smtp'};
    } catch (err) {
      if (canFallbackToDevPreview && isSmtpAuthFailure(err)) {
        smtpDevAuthBackoffUntilMs = Date.now() + 30 * 60 * 1000;
        console.info(
          `[Maple Mailer][Dev Preview Fallback] Skipping live SMTP delivery in development for "${params.subject}" (Action URL: ${params.previewUrl}).`,
        );
        return {
          sent: false,
          provider: 'unconfigured',
          devPreviewUrl: params.previewUrl,
        };
      }
      throw err;
    }
  }

  if (config.email.allowDevPreview) {
    console.info(
      `[Maple Mailer][Preview Only - No Email Transport Configured] To: ${params.to} | Subject: ${params.subject} | Action URL: ${params.previewUrl}`,
    );
    return {
      sent: false,
      provider: 'unconfigured',
      devPreviewUrl: params.previewUrl,
    };
  }

  return {
    sent: false,
    provider: 'unconfigured',
  };
}

export function renderOfficialMapleEmail(params: {
  categoryLabel: string;
  headline: string;
  greetingName: string;
  introParagraph?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  omitBottomCta?: boolean;
  compact?: boolean;
  showReplyAboveLine?: boolean;
  expiryNotice?: string;
  securityNotice?: string;
  detailBlockHtml?: string;
  customBodyAboveHtml?: string;
  afterDetailHtml?: string;
  logoUrl?: string;
}): string {
  const safeCategory = escapeHtml(params.categoryLabel);
  const safeHeadline = escapeHtml(params.headline);
  const safeGreeting = escapeHtml(params.greetingName);
  const safeIntro = escapeHtml(params.introParagraph ?? '');
  const safeSecurity = escapeHtml(params.securityNotice ?? '');
  const safeCtaLabel = params.ctaLabel ? escapeHtml(params.ctaLabel) : '';
  const safeCtaUrl = params.ctaUrl ? escapeHtml(params.ctaUrl) : '';
  const safeExpiry = params.expiryNotice ? escapeHtml(params.expiryNotice) : '';
  const safeLogoUrl = escapeHtml(resolveSafeLogoUrl(params.logoUrl));
  const isCompact = Boolean(params.compact);
  const outerPad = isCompact ? '18px 12px' : '32px 16px';
  const cardMaxWidth = isCompact ? '480px' : '580px';
  const headerPad = isCompact ? '14px 20px' : '20px 28px';
  const bodyPad = isCompact ? '20px 20px 16px 20px' : '32px 28px 24px 28px';
  const footerPad = isCompact ? '12px 20px' : '18px 28px';
  const headlineSize = isCompact ? '18px' : '22px';

  const aboveBodyHtml =
    params.customBodyAboveHtml ??
    `<p style="margin:0 0 ${isCompact ? '10px' : '14px'} 0;font-size:${isCompact ? '14px' : '15px'};line-height:1.55;color:#334155;overflow-wrap:anywhere;word-break:break-word;">
      Hello <strong style="color:#0F172A;">${safeGreeting}</strong>,
    </p>
    <p style="margin:0 0 ${isCompact ? '14px' : '20px'} 0;font-size:${isCompact ? '14px' : '15px'};line-height:1.55;color:#334155;overflow-wrap:anywhere;word-break:break-word;">
      ${safeIntro}
    </p>`;

  const bottomCtaHtml =
    !isCompact && !params.omitBottomCta && safeCtaUrl && safeCtaLabel
      ? renderMapleCtaButtonHtml(params.ctaLabel ?? '', params.ctaUrl ?? '')
      : '';

  const replyAboveLineHtml = params.showReplyAboveLine
    ? `<div style="font-size:11px;color:#94A3B8;text-align:center;margin:0 0 10px 0;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">##- Please type your reply above this line -##</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeadline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7EFE9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;-webkit-font-smoothing:antialiased;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#F7EFE9;padding:${outerPad};">
      <tr>
        <td align="center">
          ${replyAboveLineHtml}
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="table-layout:fixed;max-width:${cardMaxWidth};background-color:#FFFFFF;border:1px solid #EED8C9;border-radius:14px;overflow:hidden;">
            <!-- Official Brand Header -->
            <tr>
              <td style="background-color:#1D0902;border-bottom:3px solid #E25303;padding:${headerPad};">
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                  <tr>
                    <td valign="middle">
                      <table role="presentation" cellpadding="0" cellspacing="0">
                        <tr>
                          <td valign="middle" align="center" style="width:${isCompact ? '30px' : '36px'};height:${isCompact ? '30px' : '36px'};text-align:center;vertical-align:middle;padding:0;line-height:0;">
                            <img src="${safeLogoUrl}" alt="Maple Client" width="${isCompact ? '28' : '34'}" height="${isCompact ? '28' : '34'}" style="display:block;margin:0 auto;width:${isCompact ? '28px' : '34px'};height:${isCompact ? '28px' : '34px'};border-radius:8px;border:0;outline:none;text-decoration:none;" />
                          </td>
                          <td valign="middle" style="padding-left:10px;vertical-align:middle;">
                            <div style="font-size:${isCompact ? '13px' : '15px'};font-weight:800;letter-spacing:0.06em;color:#FFFFFF;text-transform:uppercase;line-height:1.2;">
                              Maple Client
                            </div>
                            <div style="font-size:11px;font-weight:600;color:#FFB58A;letter-spacing:0.04em;margin-top:2px;">
                              ${safeCategory}
                            </div>
                          </td>
                        </tr>
                      </table>
                    </td>
                    <td valign="middle" align="right" style="font-size:11px;color:#E8C5B3;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
                      mapleclient.net
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Main Content -->
            <tr>
              <td style="padding:${bodyPad};overflow-wrap:anywhere;word-break:break-word;">
                <h1 style="margin:0 0 ${isCompact ? '10px' : '14px'} 0;font-size:${headlineSize};font-weight:800;line-height:1.3;color:#0F172A;letter-spacing:-0.01em;overflow-wrap:anywhere;word-break:break-word;">
                  ${safeHeadline}
                </h1>

                ${aboveBodyHtml}

                ${params.detailBlockHtml ?? ''}

                ${params.afterDetailHtml ?? ''}

                ${bottomCtaHtml}

                ${
                  safeExpiry
                    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 18px 0;background-color:#FFF7F2;border:1px solid #F4D3BE;border-radius:10px;">
                        <tr>
                          <td style="padding:12px 16px;font-size:12px;line-height:1.5;color:#7C2D12;">
                            <strong style="color:#9A3412;">Security Window:</strong> ${safeExpiry}
                          </td>
                        </tr>
                      </table>`
                    : ''
                }

                ${
                  !isCompact && safeCtaUrl
                    ? `<div style="margin:0 0 20px 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
                        <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">
                          Button not working? Copy and paste this link:
                        </div>
                        <div style="font-size:12px;line-height:1.5;color:#0F172A;word-break:break-all;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
                          <a href="${safeCtaUrl}" style="color:#E25303;text-decoration:underline;">${safeCtaUrl}</a>
                        </div>
                      </div>`
                    : ''
                }

                ${
                  safeSecurity
                    ? `<p style="margin:0;font-size:${isCompact ? '12px' : '13px'};line-height:1.55;color:#64748B;">
                  ${safeSecurity}
                </p>`
                    : ''
                }
              </td>
            </tr>

            <!-- Official Footer -->
            <tr>
              <td style="background-color:#FFF9F5;border-top:1px solid #F1DFD3;padding:${footerPad};">
                <p style="margin:0 0 4px 0;font-size:12px;font-weight:700;color:#334155;">
                  Maple Client Account &amp; Security Team
                </p>
                <p style="margin:0;font-size:11px;line-height:1.45;color:#64748B;">
                  Reply directly to this email if you need more help · <a href="mailto:support@mapleclient.net" style="color:#E25303;text-decoration:none;font-weight:600;">support@mapleclient.net</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildVerificationEmailPayload(params: {
  to: string;
  handle: string;
  token: string;
  baseUrl: string;
}) {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const cleanHandle = stripLeadingAt(params.handle);
  const verifyUrl = `${baseUrl}/account?verify_token=${encodeURIComponent(params.token)}`;

  return {
    to: params.to,
    subject: '[Maple Client] Verify your email address',
    previewUrl: verifyUrl,
    text: [
      'MAPLE CLIENT — EMAIL VERIFICATION',
      '',
      `Hello ${cleanHandle},`,
      '',
      'Please confirm your email address to activate full Maple Account security, Discord linking protection, and password recovery.',
      '',
      `Verify Email Address (valid for 24 hours):`,
      verifyUrl,
      '',
      'Security Notice:',
      'If you did not create or update a Maple Account, no action is needed and you can safely ignore this email.',
      '',
      'Maple Client Account & Security Team · https://mapleclient.net · support@mapleclient.net',
    ].join('\n'),
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: 'Email Verification',
      headline: 'Verify your Maple Account email',
      greetingName: cleanHandle,
      introParagraph:
        'Thank you for registering with Maple Client. Please confirm your email address to activate full Maple Account security, password recovery, and account protection.',
      ctaLabel: 'Verify Email Address',
      ctaUrl: verifyUrl,
      expiryNotice: 'This verification link expires in 24 hours and can only be used once.',
      securityNotice:
        'If you did not register a Maple Account or link this email address, you can safely ignore this message—your email will not be verified without clicking the link above.',
    }),
  };
}

export async function sendVerificationEmail(
  config: ServerConfig,
  params: {to: string; handle: string; token: string; baseUrl: string},
): Promise<EmailSendResult> {
  return deliverEmail(config, buildVerificationEmailPayload(params));
}

export function buildPasswordResetEmailPayload(params: {
  to: string;
  handle: string;
  token: string;
  baseUrl: string;
}) {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const cleanHandle = stripLeadingAt(params.handle);
  const resetUrl = `${baseUrl}/account?reset_token=${encodeURIComponent(params.token)}`;

  return {
    to: params.to,
    subject: '[Maple Client] Password reset instructions',
    previewUrl: resetUrl,
    text: [
      'MAPLE CLIENT — ACCOUNT SECURITY',
      '',
      `Hello ${cleanHandle},`,
      '',
      'We received a request to reset the password for your Maple Account.',
      '',
      'Reset Password (valid for 30 minutes, single-use):',
      resetUrl,
      '',
      'Security Notice:',
      'If you did not request a password reset, your password has NOT been changed. You can safely ignore this email or contact support@mapleclient.net.',
      '',
      'Maple Client Account & Security Team · https://mapleclient.net · support@mapleclient.net',
    ].join('\n'),
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: 'Account Security',
      headline: 'Reset your Maple Account password',
      greetingName: cleanHandle,
      introParagraph:
        'We received a password reset request for your Maple Client account. Click the button below to choose a new password.',
      ctaLabel: 'Reset Account Password',
      ctaUrl: resetUrl,
      expiryNotice: 'This link expires in 30 minutes and is automatically invalidated after one use.',
      securityNotice:
        'Did not request this reset? Your existing password remains unchanged and secure. You can safely ignore this email, or contact support@mapleclient.net if you notice unusual activity.',
    }),
  };
}

export async function sendPasswordResetEmail(
  config: ServerConfig,
  params: {to: string; handle: string; token: string; baseUrl: string},
): Promise<EmailSendResult> {
  return deliverEmail(config, buildPasswordResetEmailPayload(params));
}

export function buildSupportTicketEmailPayloads(params: {
  supportInbox: string;
  ticketId: string;
  senderName: string;
  senderEmail: string;
  category: string;
  subject: string;
  message: string;
  accountHandle?: string | null;
  baseUrl: string;
}) {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const cleanSender = stripLeadingAt(params.senderName);
  const safeName = escapeHtml(cleanSender);
  const safeEmail = escapeHtml(params.senderEmail);
  const safeCat = escapeHtml(params.category);
  const safeSubj = escapeHtml(params.subject);
  const safeMsg = escapeHtml(params.message).replaceAll('\n', '<br />');
  const cleanAccountHandle = params.accountHandle ? stripLeadingAt(params.accountHandle) : '';
  const safeHandle = cleanAccountHandle ? escapeHtml(cleanAccountHandle) : 'Guest / Unlinked';

  const inbox = {
    to: params.supportInbox,
    replyTo: params.senderEmail,
    subject: `[Maple Support ${params.ticketId}] [${params.category}] ${params.subject}`,
    previewUrl: `${baseUrl}/staff`,
    text: `New Maple Support Ticket ${params.ticketId}\nFrom: ${cleanSender} <${params.senderEmail}>\nMaple Handle: ${cleanAccountHandle || 'Guest'}\nCategory: ${params.category}\nSubject: ${params.subject}\n\n${params.message}`,
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: `Support Queue · ${params.ticketId}`,
      headline: `New Support Request (${params.ticketId})`,
      greetingName: 'Maple Support Staff',
      introParagraph: `${cleanSender} submitted a new request under ${params.category}. Reply directly to this email to reach ${params.senderEmail}.`,
      detailBlockHtml: `<div style="margin:0 0 22px 0;padding:16px 18px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:13px;line-height:1.6;color:#1E293B;overflow:hidden;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
        <div style="margin-bottom:8px;"><strong>From:</strong> ${safeName} (${safeEmail})</div>
        <div style="margin-bottom:8px;"><strong>Maple Handle:</strong> ${safeHandle}</div>
        <div style="margin-bottom:12px;"><strong>Category:</strong> ${safeCat} · <strong>Subject:</strong> ${safeSubj}</div>
        <div style="padding-top:10px;border-top:1px solid #E2E8F0;font-size:14px;">${safeMsg}</div>
      </div>`,
      showReplyAboveLine: true,
      securityNotice: 'Logged in the Maple Panel under Support Inbox.',
    }),
  };

  const confirmation = {
    to: params.senderEmail,
    subject: `[Maple Support · ${params.ticketId}] We received your request`,
    previewUrl: `${baseUrl}/support`,
    text: `Hello ${cleanSender},\n\nWe received your support request (${params.ticketId}) under "${params.category}".\nSubject: ${params.subject}\n\nOur support team will reply to this email address shortly.`,
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: `Support Ticket · ${params.ticketId}`,
      headline: `We received your support request`,
      greetingName: cleanSender,
      introParagraph: `Thank you for contacting Maple Support. Your ticket (${params.ticketId}) under "${params.category}" is now in our staff queue, and we will reply directly to ${params.senderEmail}.`,
      detailBlockHtml: `<div style="margin:0 0 22px 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:13px;line-height:1.5;color:#334155;overflow:hidden;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
        <strong>Subject:</strong> ${safeSubj}<br />
        <strong>Ticket ID:</strong> <span style="font-family:'SFMono-Regular',Consolas,monospace;color:#0F172A;">${escapeHtml(params.ticketId)}</span>
      </div>`,
      ctaLabel: 'View Ticket in Maple Support',
      ctaUrl: `${baseUrl}/support`,
      showReplyAboveLine: true,
      securityNotice:
        'You can reply directly to this thread or check ticket status anytime while signed into your Maple Account.',
    }),
  };

  return {inbox, confirmation};
}

export async function sendSupportTicketEmail(
  config: ServerConfig,
  params: {
    ticketId: string;
    senderName: string;
    senderEmail: string;
    category: string;
    subject: string;
    message: string;
    accountHandle?: string | null;
    baseUrl: string;
  },
): Promise<{inboxSent: boolean; confirmationSent: boolean; provider: 'smtp' | 'unconfigured'}> {
  const {inbox, confirmation} = buildSupportTicketEmailPayloads({
    ...params,
    supportInbox: config.email.supportInbox,
  });

  const inboxRes = await deliverEmail(config, inbox);

  let confirmationSent = false;
  try {
    const confirmRes = await deliverEmail(config, confirmation);
    confirmationSent = confirmRes.sent;
  } catch (err) {
    console.warn('[Maple Mailer] Support requester confirmation failed:', err);
  }

  return {
    inboxSent: inboxRes.sent,
    confirmationSent,
    provider: inboxRes.provider,
  };
}

export function buildSupportReplyEmailPayload(params: {
  ticketId: string;
  toEmail: string;
  recipientName: string;
  subject: string;
  replyMessage: string;
  staffHandle: string;
  teamName?: string | null;
  agentIconUrl?: string | null;
  replyTime?: string;
  baseUrl: string;
}) {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const cleanStaff = stripLeadingAt(params.staffHandle);
  const firstName = extractFirstName(cleanStaff);
  const teamLabel = (params.teamName ?? '').trim() || 'Maple Support';
  const cleanRecipient = stripLeadingAt(params.recipientName);
  const cleanReply = params.replyMessage.replace(/\r\n/g, '\n').trim();
  const replyTime = params.replyTime ?? formatEmailReplyTimestamp();
  const ticketSlug = params.ticketId.trim().replace(/^#/, '') || params.ticketId.trim();
  const ticketUrl = `${baseUrl}/support/requests/${encodeURIComponent(ticketSlug)}`;
  const resolvedIconUrl = params.agentIconUrl
    ? params.agentIconUrl.startsWith('/') && !params.agentIconUrl.startsWith('//')
      ? `${baseUrl}${params.agentIconUrl}`
      : params.agentIconUrl
    : null;

  return {
    to: params.toEmail,
    subject: `Re: [Maple Support · ${params.ticketId}] ${params.subject}`,
    previewUrl: ticketUrl,
    text: `Hello ${cleanRecipient},\n\nYou have a new reply on your ticket (${params.ticketId}):\n\n${cleanReply}\n\n— ${firstName} (${teamLabel}) · ${replyTime}`,
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: `Support Ticket · ${params.ticketId}`,
      headline: `Re: [Maple Support · ${params.ticketId}] ${params.subject}`,
      greetingName: cleanRecipient,
      introParagraph: `You have a new reply on your ticket (${params.ticketId}).`,
      detailBlockHtml: buildSupportReplyGrayBoxHtml({
        agentName: cleanStaff,
        agentFirstName: firstName,
        teamName: teamLabel,
        replyTime,
        agentIconUrl: resolvedIconUrl,
        replyMessage: cleanReply,
      }),
      compact: true,
      omitBottomCta: true,
      showReplyAboveLine: true,
      securityNotice: 'Reply directly to this email if you need anything else.',
    }),
  };
}

export async function sendSupportReplyEmail(
  config: ServerConfig,
  params: {
    ticketId: string;
    toEmail: string;
    recipientName: string;
    subject: string;
    replyMessage: string;
    staffHandle: string;
    teamName?: string | null;
    agentIconUrl?: string | null;
    replyTime?: string;
    baseUrl: string;
  },
  customSender?: (payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
    previewUrl: string;
  }) => Promise<EmailSendResult> | EmailSendResult,
): Promise<EmailSendResult> {
  const mailPayload = buildSupportReplyEmailPayload(params);

  if (customSender) {
    return customSender(mailPayload);
  }
  return deliverEmail(config, mailPayload);
}

export async function sendSupportStatusUpdateEmail(
  config: ServerConfig,
  params: {
    ticketId: string;
    toEmail: string;
    recipientName: string;
    subject: string;
    status: string;
    note?: string;
    baseUrl: string;
  },
): Promise<EmailSendResult> {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const cleanRecipient = stripLeadingAt(params.recipientName);
  const safeStatus = escapeHtml(params.status.replaceAll('_', ' '));
  const safeNote = params.note ? escapeHtml(params.note.replace(/\r\n/g, '\n').trim()).replaceAll('\n', '<br />') : '';
  const ticketSlug = params.ticketId.trim().replace(/^#/, '') || params.ticketId.trim();
  const ticketUrl = `${baseUrl}/support/requests/${encodeURIComponent(ticketSlug)}`;

  return deliverEmail(config, {
    to: params.toEmail,
    subject: `[Maple Support · ${params.ticketId}] Status updated to ${params.status.replaceAll('_', ' ')}`,
    previewUrl: ticketUrl,
    text: `Hello ${cleanRecipient},\n\nYour Maple Support ticket ${params.ticketId} (${params.subject}) is now marked "${params.status.replaceAll('_', ' ')}".${params.note ? `\n\n${params.note}` : ''}\n\nVisit ${ticketUrl} to review the conversation or submit satisfaction feedback.`,
    html: renderOfficialMapleEmail({
      logoUrl: `${baseUrl}/assets/aistudio/cirrus-logo.png`,
      categoryLabel: `Support Ticket · ${params.ticketId}`,
      headline: `Support ticket status: ${safeStatus}`,
      greetingName: cleanRecipient,
      introParagraph: `Your Maple Support ticket (${params.ticketId}) has been updated to "${safeStatus}".`,
      detailBlockHtml: safeNote
        ? `<div style="margin:0 0 22px 0;padding:16px 18px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;font-size:14px;line-height:1.6;color:#1E293B;overflow:hidden;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">${safeNote}</div>`
        : undefined,
      ctaLabel: 'View Ticket in Maple Support',
      ctaUrl: ticketUrl,
      showReplyAboveLine: true,
      securityNotice:
        'If your ticket is resolved, you can rate your support experience directly on the ticket page.',
    }),
  });
}
