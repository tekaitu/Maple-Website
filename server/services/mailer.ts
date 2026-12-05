import nodemailer from 'nodemailer';
import type {ServerConfig} from '../config/env.ts';

export interface EmailSendResult {
  sent: boolean;
  provider: 'smtp' | 'unconfigured';
  devPreviewUrl?: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function deliverEmail(
  config: ServerConfig,
  params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    previewUrl: string;
    replyTo?: string;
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

const MAPLE_EMAIL_LOGO_PATH =
  '/assets/aistudio/image_2026-11-23_185242642-removebg-preview_0f413fb0.webp';

function resolveEmailLogoUrl(baseUrl?: string): string {
  if (baseUrl && baseUrl.startsWith('https://')) {
    return `${baseUrl.replace(/\/+$/, '')}${MAPLE_EMAIL_LOGO_PATH}`;
  }
  return `https://mapleclient.net${MAPLE_EMAIL_LOGO_PATH}`;
}

function renderOfficialMapleEmail(params: {
  categoryLabel: string;
  headline: string;
  greetingName: string;
  introParagraph?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  expiryNotice?: string;
  securityNotice?: string;
  detailBlockHtml?: string;
  baseUrl?: string;
  isSupportTemplate?: boolean;
  showReplyAboveLine?: boolean;
}): string {
  const safeCategory = escapeHtml(params.categoryLabel);
  const safeHeadline = escapeHtml(params.headline);
  const safeGreeting = escapeHtml(params.greetingName);
  const safeIntro = params.introParagraph ? escapeHtml(params.introParagraph) : '';
  const safeSecurity = params.securityNotice ? escapeHtml(params.securityNotice) : '';
  const safeCtaLabel = !params.isSupportTemplate && params.ctaLabel ? escapeHtml(params.ctaLabel) : '';
  const safeCtaUrl = !params.isSupportTemplate && params.ctaUrl ? escapeHtml(params.ctaUrl) : '';
  const safeExpiry = !params.isSupportTemplate && params.expiryNotice ? escapeHtml(params.expiryNotice) : '';
  const safeLogoUrl = escapeHtml(resolveEmailLogoUrl(params.baseUrl));

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeadline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7EFE9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;-webkit-font-smoothing:antialiased;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#F7EFE9;padding:32px 16px;">
      <tr>
        <td align="center">
          ${
            params.showReplyAboveLine
              ? `<div style="max-width:580px;margin:0 auto 12px auto;text-align:center;font-size:12px;line-height:1.4;color:#94A3B8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                  ##- Please type your reply above this line -##
                </div>`
              : ''
          }
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:580px;background-color:#FFFFFF;border:1px solid #EED8C9;border-radius:16px;overflow:hidden;">
            <!-- Official Brand Header -->
            <tr>
              <td style="background-color:#1D0902;border-bottom:3px solid #E25303;padding:20px 28px;">
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                  <tr>
                    <td valign="middle">
                      <table role="presentation" cellpadding="0" cellspacing="0">
                        <tr>
                          <td valign="middle" style="width:34px;height:34px;text-align:center;">
                            <img src="${safeLogoUrl}" alt="Maple Client" width="32" height="32" style="display:block;width:32px;height:32px;border:0;outline:none;object-fit:contain;" />
                          </td>
                          <td valign="middle" style="padding-left:12px;">
                            <div style="font-size:15px;font-weight:800;letter-spacing:0.06em;color:#FFFFFF;text-transform:uppercase;line-height:1.2;">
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
              <td style="padding:32px 28px 28px 28px;">
                <h1 style="margin:0 0 14px 0;font-size:22px;font-weight:800;line-height:1.3;color:#0F172A;letter-spacing:-0.01em;">
                  ${safeHeadline}
                </h1>

                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
                  Hello <strong style="color:#0F172A;">${safeGreeting}</strong>,
                </p>

                ${
                  safeIntro
                    ? `<p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;">
                        ${safeIntro}
                      </p>`
                    : ''
                }

                ${
                  safeCtaUrl && safeCtaLabel
                    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px 0;">
                        <tr>
                          <td style="border-radius:10px;background-color:#E25303;">
                            <a href="${safeCtaUrl}" target="_blank" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">
                              ${safeCtaLabel}
                            </a>
                          </td>
                        </tr>
                      </table>`
                    : ''
                }

                ${params.detailBlockHtml ?? ''}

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
                  safeCtaUrl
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
                  !params.isSupportTemplate && safeSecurity
                    ? `<p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
                        ${safeSecurity}
                      </p>`
                    : ''
                }
              </td>
            </tr>

            ${
              !params.isSupportTemplate
                ? `<!-- Official Footer -->
                  <tr>
                    <td style="background-color:#FFF9F5;border-top:1px solid #F1DFD3;padding:18px 28px;">
                      <p style="margin:0 0 4px 0;font-size:12px;font-weight:700;color:#334155;">
                        Maple Client Account &amp; Security Team
                      </p>
                      <p style="margin:0;font-size:11px;line-height:1.5;color:#64748B;">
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
      detailBlockHtml: `<div style="margin:0;font-size:14px;line-height:1.65;color:#1E293B;">
        <div style="margin-bottom:6px;"><strong>From:</strong> ${safeName} (${safeEmail})</div>
        <div style="margin-bottom:6px;"><strong>Maple Handle:</strong> ${safeHandle}</div>
        <div style="margin-bottom:14px;"><strong>Category:</strong> ${safeCat} · <strong>Subject:</strong> ${safeSubj}</div>
        <div style="padding-top:12px;border-top:1px solid #E2E8F0;font-size:14px;color:#334155;">${safeMsg}</div>
      </div>`,
      baseUrl: params.baseUrl,
      isSupportTemplate: true,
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
      detailBlockHtml: `<div style="margin:0;font-size:14px;line-height:1.6;color:#334155;">
          <div><strong style="color:#0F172A;">Subject:</strong> ${safeSubj}</div>
          <div style="margin-top:4px;"><strong style="color:#0F172A;">Ticket ID:</strong> <span style="font-family:'SFMono-Regular',Consolas,monospace;color:#0F172A;">${escapeHtml(params.ticketId)}</span></div>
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
  baseUrl: string;
}) {
  const safeReply = escapeHtml(params.replyMessage).replaceAll('\n', '<br />');
  const safeStaff = escapeHtml(params.staffHandle);

  return {
    to: params.toEmail,
    subject: `Re: [Maple Support · ${params.ticketId}] ${params.subject}`,
    previewUrl: `${params.baseUrl}/support`,
    text: `Hello ${params.recipientName},\n\n${params.staffHandle} (Maple Support):\n\n${params.replyMessage}`,
    html: renderOfficialMapleEmail({
      categoryLabel: `Support Update · ${params.ticketId}`,
      headline: 'Maple Support replied to your ticket',
      greetingName: params.recipientName,
      detailBlockHtml: `<div style="margin:0;">
        <div style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#0F172A;">
          ${safeStaff} <span style="font-weight:600;color:#64748B;">(Maple Support)</span>
        </div>
        <div style="margin:0;font-size:15px;line-height:1.65;color:#334155;">
          ${safeReply}
        </div>
      </div>`,
      baseUrl: params.baseUrl,
      isSupportTemplate: true,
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
    baseUrl: string;
  },
): Promise<EmailSendResult> {
  return deliverEmail(config, buildSupportReplyEmailPayload(params));
}
