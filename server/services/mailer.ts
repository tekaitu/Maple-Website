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

export const MAPLE_EMAIL_LOGO_PATH = '/assets/aistudio/logobg_a53fe904.png';

const LONG_WRAP_CSS =
  'max-width:100%;box-sizing:border-box;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;white-space:normal;';

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function stripLeadingAt(value: string): string {
  return value.replace(/^@+/, '').trim();
}

export function extractFirstName(name: string): string {
  const cleaned = stripLeadingAt(name);
  if (!cleaned) return 'Maple Support';
  const token = cleaned.split(/[\s._-]+/).find(Boolean);
  return token || cleaned;
}

export function formatEmailReplyTimestamp(isoOrDate: string | Date = new Date()): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const target = Number.isNaN(date.getTime()) ? new Date() : date;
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

export function resolveSafeAssetOrHttpUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || /[\s<>"'`]/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\/(?!\/)/.test(trimmed)) return trimmed;
  return null;
}

export function renderMapleCtaButtonHtml(label: string, url: string): string {
  const safeLabel = escapeHtml(label);
  const safeUrl = escapeHtml(resolveSafeAssetOrHttpUrl(url) ?? 'https://mapleclient.net/support');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px 0;max-width:100%;">
  <tr>
    <td style="border-radius:10px;background-color:#E25303;">
      <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;${LONG_WRAP_CSS}">
        ${safeLabel}
      </a>
    </td>
  </tr>
</table>`;
}

export function buildSupportReplyGrayBoxHtml(params: {
  agentName: string;
  agentFirstName?: string;
  teamName?: string;
  replyTime?: string;
  agentIconUrl?: string | null;
  replyMessage: string;
}): string {
  const cleanAgent = stripLeadingAt(params.agentName) || 'Maple Support';
  const firstName = extractFirstName(params.agentFirstName || cleanAgent);
  const safeAgentFirst = escapeHtml(firstName);
  const safeTeam = escapeHtml((params.teamName ?? '').trim() || 'Maple Support');
  const safeReplyTime = escapeHtml((params.replyTime ?? '').trim() || formatEmailReplyTimestamp());
  const safeIconUrl = resolveSafeAssetOrHttpUrl(params.agentIconUrl);
  const normalizedMsg = params.replyMessage.replace(/\r\n/g, '\n').trim();
  const safeReplyHtml = escapeHtml(normalizedMsg).replaceAll('\n', '<br />');

  const iconCell = safeIconUrl
    ? `<td width="40" valign="middle" style="width:40px;padding-right:10px;">
        <img src="${escapeHtml(safeIconUrl)}" alt="${safeAgentFirst}" width="32" height="32" style="display:block;width:32px;height:32px;border-radius:8px;object-fit:cover;border:1px solid #CBD5E1;" />
      </td>`
    : '';

  // Keep nested tags strictly non-div inside data-maple-reply-box so outer div matches reliably.
  return `<div data-maple-reply-box="true" style="margin:0 0 18px 0;padding:16px 18px;background-color:#F1F5F9;border:1px solid #E2E8F0;border-radius:12px;${LONG_WRAP_CSS}overflow:hidden;">
  <p style="margin:0 0 14px 0;font-size:14px;line-height:1.65;color:#1E293B;${LONG_WRAP_CSS}">${safeReplyHtml}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;table-layout:fixed;border-top:1px solid #CBD5E1;padding-top:12px;">
    <tr>
      ${iconCell}
      <td valign="middle" style="padding-top:10px;${LONG_WRAP_CSS}">
        <span style="display:block;font-size:13px;line-height:1.4;color:#0F172A;${LONG_WRAP_CSS}"><strong>${safeAgentFirst}</strong> <span style="font-weight:500;color:#475569;">(${safeTeam})</span></span>
        <span style="display:block;font-size:11px;line-height:1.4;color:#64748B;margin-top:2px;${LONG_WRAP_CSS}">${safeReplyTime}</span>
      </td>
    </tr>
  </table>
</div>`;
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
): Promise<EmailSendResult> {
  // Deliver exclusively via configured SMTP server (Private Email, Gmail SMTP, or custom SMTP).
  if (config.email.smtpHost) {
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

    const transporter = nodemailer.createTransport({
      host: config.email.smtpHost,
      port: config.email.smtpPort,
      secure: config.email.smtpSecure,
      requireTLS: !config.email.smtpSecure && config.email.smtpPort === 587,
      auth:
        config.email.smtpUser && config.email.smtpPass
          ? {user: config.email.smtpUser, pass: config.email.smtpPass}
          : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    await transporter.sendMail({
      from: config.email.from,
      to: params.to,
      replyTo: params.replyTo,
      subject: params.subject,
      text: params.text,
      html: params.html,
      attachments:
        params.inlineAttachments && params.inlineAttachments.length > 0
          ? params.inlineAttachments.map((att) => ({
              filename: att.filename,
              content: att.content,
              cid: att.cid,
              contentType: att.contentType,
            }))
          : undefined,
    });
    return {sent: true, provider: 'smtp'};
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

function resolveEmailLogoUrl(baseUrl?: string, explicitLogoUrl?: string): string {
  const safeExplicit = resolveSafeAssetOrHttpUrl(explicitLogoUrl);
  if (safeExplicit && /^https?:\/\//i.test(safeExplicit)) {
    return safeExplicit;
  }
  if (baseUrl && /^https?:\/\//i.test(baseUrl)) {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    if (safeExplicit && safeExplicit.startsWith('/')) {
      return `${cleanBase}${safeExplicit}`;
    }
    return `${cleanBase}${MAPLE_EMAIL_LOGO_PATH}`;
  }
  if (safeExplicit && safeExplicit.startsWith('/')) {
    return `https://mapleclient.net${safeExplicit}`;
  }
  return `https://mapleclient.net${MAPLE_EMAIL_LOGO_PATH}`;
}

export function renderOfficialMapleEmail(params: {
  logoUrl?: string;
  categoryLabel: string;
  headline: string;
  greetingName: string;
  introParagraph?: string;
  customBodyAboveHtml?: string;
  detailBlockHtml?: string;
  afterDetailHtml?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  omitBottomCta?: boolean;
  compact?: boolean;
  expiryNotice?: string;
  securityNotice?: string;
  baseUrl?: string;
  isSupportTemplate?: boolean;
  showReplyAboveLine?: boolean;
}): string {
  const safeCategory = escapeHtml(params.categoryLabel);
  const safeHeadline = escapeHtml(params.headline);
  const safeGreeting = escapeHtml(params.greetingName);
  const safeIntro = params.introParagraph ? escapeHtml(params.introParagraph) : '';
  const safeSecurity = params.securityNotice ? escapeHtml(params.securityNotice) : '';
  const showBottomCta = !params.isSupportTemplate && !params.omitBottomCta;
  const safeCtaLabel = showBottomCta && params.ctaLabel ? escapeHtml(params.ctaLabel) : '';
  const safeCtaUrl = showBottomCta && params.ctaUrl ? escapeHtml(params.ctaUrl) : '';
  const safeExpiry = showBottomCta && params.expiryNotice ? escapeHtml(params.expiryNotice) : '';
  const safeLogoUrl = escapeHtml(resolveEmailLogoUrl(params.baseUrl, params.logoUrl));
  const cardWidth = params.compact ? 480 : 580;
  const showReplyLine = params.showReplyAboveLine ?? Boolean(params.compact || params.isSupportTemplate);
  const topNotice =
    !params.isSupportTemplate && safeSecurity
      ? safeSecurity
      : params.isSupportTemplate && safeSecurity
        ? safeSecurity
        : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeadline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7EFE9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;-webkit-font-smoothing:antialiased;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#F7EFE9;padding:32px 16px;width:100%;table-layout:fixed;">
      <tr>
        <td align="center" style="width:100%;">
          ${
            showReplyLine
              ? `<div style="max-width:${cardWidth}px;width:100%;margin:0 auto 12px auto;text-align:center;font-size:12px;line-height:1.4;color:#94A3B8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;${LONG_WRAP_CSS}">
                  ##- Please type your reply above this line -##
                </div>`
              : ''
          }
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:${cardWidth}px;width:100%;table-layout:fixed;background-color:#FFFFFF;border:1px solid #EED8C9;border-radius:16px;overflow:hidden;">
            <!-- Official Brand Header -->
            <tr>
              <td align="center" style="background-color:#1D0902;border-bottom:3px solid #E25303;padding:20px 24px;text-align:center;">
                <img src="${safeLogoUrl}" alt="Maple Client" width="40" height="40" style="display:block;margin:0 auto 8px auto;width:40px;height:40px;border:0;outline:none;object-fit:contain;" />
                <div style="font-size:15px;font-weight:800;letter-spacing:0.06em;color:#FFFFFF;text-transform:uppercase;line-height:1.2;${LONG_WRAP_CSS}">
                  Maple Client
                </div>
                <div style="font-size:11px;font-weight:600;color:#FFB58A;letter-spacing:0.04em;margin-top:3px;${LONG_WRAP_CSS}">
                  ${safeCategory} · mapleclient.net
                </div>
              </td>
            </tr>

            <!-- Main Content -->
            <tr>
              <td style="padding:${params.compact ? '26px 24px 24px 24px' : '32px 28px 28px 28px'};${LONG_WRAP_CSS}">
                <h1 style="margin:0 0 14px 0;font-size:${params.compact ? '20px' : '22px'};font-weight:800;line-height:1.3;color:#0F172A;letter-spacing:-0.01em;${LONG_WRAP_CSS}">
                  ${safeHeadline}
                </h1>

                ${
                  params.customBodyAboveHtml !== undefined
                    ? params.customBodyAboveHtml
                        ? `<div style="margin:0 0 16px 0;${LONG_WRAP_CSS}">${params.customBodyAboveHtml}</div>`
                        : ''
                    : `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;${LONG_WRAP_CSS}">
                        Hello <strong style="color:#0F172A;">${safeGreeting}</strong>,
                      </p>
                      ${
                        safeIntro
                          ? `<p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;${LONG_WRAP_CSS}">
                              ${safeIntro}
                            </p>`
                          : ''
                      }`
                }

                ${
                  safeCtaUrl && safeCtaLabel
                    ? renderMapleCtaButtonHtml(params.ctaLabel ?? '', params.ctaUrl ?? '')
                    : ''
                }

                ${params.detailBlockHtml ?? ''}

                ${
                  params.afterDetailHtml
                    ? `<div style="margin:0 0 16px 0;${LONG_WRAP_CSS}">${params.afterDetailHtml}</div>`
                    : ''
                }

                ${
                  safeExpiry
                    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 18px 0;width:100%;table-layout:fixed;background-color:#FFF7F2;border:1px solid #F4D3BE;border-radius:10px;">
                        <tr>
                          <td style="padding:12px 16px;font-size:12px;line-height:1.5;color:#7C2D12;${LONG_WRAP_CSS}">
                            <strong style="color:#9A3412;">Security Window:</strong> ${safeExpiry}
                          </td>
                        </tr>
                      </table>`
                    : ''
                }

                ${
                  safeCtaUrl
                    ? `<div style="margin:0 0 20px 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;${LONG_WRAP_CSS}">
                        <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;${LONG_WRAP_CSS}">
                          Button not working? Copy and paste this link:
                        </div>
                        <div style="font-size:12px;line-height:1.5;color:#0F172A;word-break:break-all;overflow-wrap:anywhere;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
                          <a href="${safeCtaUrl}" style="color:#E25303;text-decoration:underline;word-break:break-all;overflow-wrap:anywhere;">${safeCtaUrl}</a>
                        </div>
                      </div>`
                    : ''
                }

                ${
                  topNotice
                    ? `<p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;${LONG_WRAP_CSS}">
                        ${topNotice}
                      </p>`
                    : ''
                }
              </td>
            </tr>

            ${
              !params.isSupportTemplate && !params.compact
                ? `<!-- Official Footer -->
                  <tr>
                    <td style="background-color:#FFF9F5;border-top:1px solid #F1DFD3;padding:18px 28px;${LONG_WRAP_CSS}">
                      <p style="margin:0 0 4px 0;font-size:12px;font-weight:700;color:#334155;${LONG_WRAP_CSS}">
                        Maple Client Account &amp; Security Team
                      </p>
                      <p style="margin:0;font-size:11px;line-height:1.5;color:#64748B;${LONG_WRAP_CSS}">
                        Need help? Reply to <a href="mailto:support@mapleclient.net" style="color:#E25303;text-decoration:none;font-weight:600;">support@mapleclient.net</a> or visit <a href="https://mapleclient.net/support" style="color:#E25303;text-decoration:none;font-weight:600;">mapleclient.net/support</a>.<br />
                        Never forward or share account security links with anyone, including Maple staff. Not an official Minecraft product.
                      </p>
                    </td>
                  </tr>`
                : ''
            }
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
}): {
  to: string;
  subject: string;
  previewUrl: string;
  text: string;
  html: string;
} {
  const verifyUrl = `${params.baseUrl}/account?verify_token=${encodeURIComponent(params.token)}`;
  return {
    to: params.to,
    subject: '[Maple Client] Verify your email address',
    previewUrl: verifyUrl,
    text: [
      'MAPLE CLIENT — EMAIL VERIFICATION',
      '',
      `Hello @${params.handle},`,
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
      categoryLabel: 'Email Verification',
      headline: 'Verify your Maple Account email',
      greetingName: `@${params.handle}`,
      introParagraph:
        'Thank you for registering with Maple Client. Please confirm your email address to activate full Maple Account security, password recovery, and account protection.',
      ctaLabel: 'Verify Email Address',
      ctaUrl: verifyUrl,
      expiryNotice: 'This verification link expires in 24 hours and can only be used once.',
      securityNotice:
        'If you did not register a Maple Account or link this email address, you can safely ignore this message—your email will not be verified without clicking the link above.',
      baseUrl: params.baseUrl,
      showReplyAboveLine: false,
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
}): {
  to: string;
  subject: string;
  previewUrl: string;
  text: string;
  html: string;
} {
  const resetUrl = `${params.baseUrl}/account?reset_token=${encodeURIComponent(params.token)}`;
  return {
    to: params.to,
    subject: '[Maple Client] Password reset instructions',
    previewUrl: resetUrl,
    text: [
      'MAPLE CLIENT — ACCOUNT SECURITY',
      '',
      `Hello @${params.handle},`,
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
      categoryLabel: 'Account Security',
      headline: 'Reset your Maple Account password',
      greetingName: `@${params.handle}`,
      introParagraph:
        'We received a password reset request for your Maple Client account. Click the button below to choose a new password.',
      ctaLabel: 'Reset Account Password',
      ctaUrl: resetUrl,
      expiryNotice: 'This link expires in 30 minutes and is automatically invalidated after one use.',
      securityNotice:
        'Did not request this reset? Your existing password remains unchanged and secure. You can safely ignore this email, or contact support@mapleclient.net if you notice unusual activity.',
      baseUrl: params.baseUrl,
      showReplyAboveLine: false,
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
  const safeName = escapeHtml(params.senderName);
  const safeEmail = escapeHtml(params.senderEmail);
  const safeCat = escapeHtml(params.category);
  const safeSubj = escapeHtml(params.subject);
  const safeMsg = escapeHtml(params.message).replaceAll('\n', '<br />');
  const safeHandle = params.accountHandle ? `@${escapeHtml(params.accountHandle)}` : 'Guest / Unlinked';

  const inbox = {
    to: params.supportInbox,
    replyTo: params.senderEmail,
    subject: `[Maple Support ${params.ticketId}] [${params.category}] ${params.subject}`,
    previewUrl: `${params.baseUrl}/staff`,
    text: `New Maple Support Ticket ${params.ticketId}\nFrom: ${params.senderName} <${params.senderEmail}>\nMaple Handle: ${params.accountHandle ? `@${params.accountHandle}` : 'Guest'}\nCategory: ${params.category}\nSubject: ${params.subject}\n\n${params.message}`,
    html: renderOfficialMapleEmail({
      categoryLabel: `Support Queue · ${params.ticketId}`,
      headline: `New Support Request (${params.ticketId})`,
      greetingName: 'Maple Support Staff',
      introParagraph: `${params.senderName} submitted a new request under ${params.category}.`,
      detailBlockHtml: `<div style="margin:0;font-size:14px;line-height:1.65;color:#1E293B;${LONG_WRAP_CSS}">
        <div style="margin-bottom:6px;${LONG_WRAP_CSS}"><strong>From:</strong> ${safeName} (${safeEmail})</div>
        <div style="margin-bottom:6px;${LONG_WRAP_CSS}"><strong>Maple Handle:</strong> ${safeHandle}</div>
        <div style="margin-bottom:14px;${LONG_WRAP_CSS}"><strong>Category:</strong> ${safeCat} · <strong>Subject:</strong> ${safeSubj}</div>
        <div style="padding-top:12px;border-top:1px solid #E2E8F0;font-size:14px;color:#334155;${LONG_WRAP_CSS}">${safeMsg}</div>
      </div>`,
      baseUrl: params.baseUrl,
      isSupportTemplate: true,
      showReplyAboveLine: true,
    }),
  };

  const confirmation = {
    to: params.senderEmail,
    subject: `[Maple Support · ${params.ticketId}] We received your request`,
    previewUrl: `${params.baseUrl}/support`,
    text: `Hello ${params.senderName},\n\nWe received your support request (${params.ticketId}) under "${params.category}".\nSubject: ${params.subject}\n\nOur support team will review your request shortly.`,
    html: renderOfficialMapleEmail({
      categoryLabel: `Support Ticket · ${params.ticketId}`,
      headline: 'We received your support request',
      greetingName: params.senderName,
      introParagraph: `Thank you for contacting Maple Support. Your request (${params.ticketId}) under "${params.category}" has been received.`,
      detailBlockHtml: `<div style="margin:0;font-size:14px;line-height:1.6;color:#334155;${LONG_WRAP_CSS}">
          <div style="${LONG_WRAP_CSS}"><strong style="color:#0F172A;">Subject:</strong> ${safeSubj}</div>
          <div style="margin-top:4px;${LONG_WRAP_CSS}"><strong style="color:#0F172A;">Ticket ID:</strong> <span style="font-family:'SFMono-Regular',Consolas,monospace;color:#0F172A;">${escapeHtml(params.ticketId)}</span></div>
        </div>`,
      baseUrl: params.baseUrl,
      isSupportTemplate: true,
      showReplyAboveLine: true,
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
    supportInbox: config.email.supportInbox,
    ...params,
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
  replyTime?: string | null;
  baseUrl: string;
}) {
  const safeReply = escapeHtml(params.replyMessage).replaceAll('\n', '<br />');
  const safeStaff = escapeHtml(params.staffHandle);
  const usesStructuredReplyBox = Boolean(params.teamName || params.agentIconUrl || params.replyTime);
  const detailBlockHtml = usesStructuredReplyBox
    ? buildSupportReplyGrayBoxHtml({
        agentName: params.staffHandle,
        teamName: params.teamName ?? undefined,
        agentIconUrl: params.agentIconUrl ?? undefined,
        replyTime: params.replyTime ?? undefined,
        replyMessage: params.replyMessage,
      })
    : `<div style="margin:0;${LONG_WRAP_CSS}">
        <div style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#0F172A;${LONG_WRAP_CSS}">
          ${safeStaff} <span style="font-weight:600;color:#64748B;">(Maple Support)</span>
        </div>
        <div style="margin:0;font-size:15px;line-height:1.65;color:#334155;${LONG_WRAP_CSS}">
          ${safeReply}
        </div>
      </div>`;

  return {
    to: params.toEmail,
    subject: `Re: [Maple Support · ${params.ticketId}] ${params.subject}`,
    previewUrl: `${params.baseUrl}/support`,
    text: `Hello ${params.recipientName},\n\n${params.staffHandle} (Maple Support):\n\n${params.replyMessage}`,
    html: renderOfficialMapleEmail({
      categoryLabel: `Support Update · ${params.ticketId}`,
      headline: 'Maple Support replied to your ticket',
      greetingName: params.recipientName,
      detailBlockHtml,
      baseUrl: params.baseUrl,
      isSupportTemplate: true,
      compact: usesStructuredReplyBox,
      showReplyAboveLine: true,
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
    replyTime?: string | null;
    baseUrl: string;
  },
  customDeliver?: (payload: ReturnType<typeof buildSupportReplyEmailPayload>) => Promise<EmailSendResult>,
): Promise<EmailSendResult> {
  const payload = buildSupportReplyEmailPayload(params);
  if (customDeliver) {
    return customDeliver(payload);
  }
  return deliverEmail(config, payload);
}
