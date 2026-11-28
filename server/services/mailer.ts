import nodemailer from 'nodemailer';
import type {ServerConfig} from '../config/env.ts';

export interface EmailSendResult {
  sent: boolean;
  provider: 'smtp' | 'resend' | 'unconfigured';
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
  // Always prefer SMTP when configured and never fall back to RESEND_API_KEY when SMTP_HOST is set.
  if (config.email.smtpHost) {
    if (config.email.smtpHost === 'mail.privateemail.com' && (!config.email.smtpUser || !config.email.smtpPass)) {
      console.warn(
        '[Maple Mailer] SMTP_HOST is set to mail.privateemail.com, but SMTP_USER or SMTP_PASS is missing.',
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

  if (config.email.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.email.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.email.from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Email provider rejected delivery (${res.status}): ${errBody}`);
    }
    return {sent: true, provider: 'resend'};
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

export async function sendVerificationEmail(
  config: ServerConfig,
  params: {to: string; handle: string; token: string; baseUrl: string},
): Promise<EmailSendResult> {
  const verifyUrl = `${params.baseUrl}/account?verify_token=${encodeURIComponent(params.token)}`;
  const safeHandle = escapeHtml(params.handle);
  const safeUrl = escapeHtml(verifyUrl);

  return deliverEmail(config, {
    to: params.to,
    subject: 'Verify your Maple Account email',
    previewUrl: verifyUrl,
    text: `Hello @${params.handle},\n\nVerify your Maple Account email address by opening this link (valid for 24 hours):\n${verifyUrl}\n\nIf you did not create a Maple Account, you can safely ignore this message.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#fff7f2;border:1px solid #f4d3be;border-radius:12px;color:#1e293b;">
      <h2 style="margin:0 0 12px;color:#e25303;">Verify your Maple Account</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">Hello <strong>@${safeHandle}</strong>, confirm your email address to activate full Maple Account security.</p>
      <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#e25303;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Verify Email Address</a>
      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">This link expires in 24 hours. If you did not register, you can ignore this message.</p>
    </div>`,
  });
}

export async function sendPasswordResetEmail(
  config: ServerConfig,
  params: {to: string; handle: string; token: string; baseUrl: string},
): Promise<EmailSendResult> {
  const resetUrl = `${params.baseUrl}/account?reset_token=${encodeURIComponent(params.token)}`;
  const safeHandle = escapeHtml(params.handle);
  const safeUrl = escapeHtml(resetUrl);

  return deliverEmail(config, {
    to: params.to,
    subject: 'Reset your Maple Account password',
    previewUrl: resetUrl,
    text: `Hello @${params.handle},\n\nReset your Maple Account password using this link (valid for 30 minutes):\n${resetUrl}\n\nIf you did not request a password reset, you can safely ignore this message.`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#fff7f2;border:1px solid #f4d3be;border-radius:12px;color:#1e293b;">
      <h2 style="margin:0 0 12px;color:#e25303;">Maple Account Password Reset</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">A password reset was requested for <strong>@${safeHandle}</strong>.</p>
      <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#e25303;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Reset Password</a>
      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">This link expires in 30 minutes and can only be used once.</p>
    </div>`,
  });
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
): Promise<{inboxSent: boolean; confirmationSent: boolean; provider: 'smtp' | 'resend' | 'unconfigured'}> {
  const safeName = escapeHtml(params.senderName);
  const safeEmail = escapeHtml(params.senderEmail);
  const safeCat = escapeHtml(params.category);
  const safeSubj = escapeHtml(params.subject);
  const safeMsg = escapeHtml(params.message).replaceAll('\n', '<br />');
  const safeHandle = params.accountHandle ? `@${escapeHtml(params.accountHandle)}` : 'Guest / Unlinked';

  const inboxRes = await deliverEmail(config, {
    to: config.email.supportInbox,
    replyTo: params.senderEmail,
    subject: `[Maple Support ${params.ticketId}] [${params.category}] ${params.subject}`,
    previewUrl: `${params.baseUrl}/staff`,
    text: `New Maple Support Ticket ${params.ticketId}\nFrom: ${params.senderName} <${params.senderEmail}>\nMaple Handle: ${params.accountHandle ? `@${params.accountHandle}` : 'Guest'}\nCategory: ${params.category}\nSubject: ${params.subject}\n\n${params.message}`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#fff7f2;border:1px solid #f4d3be;border-radius:12px;color:#1e293b;">
      <h2 style="margin:0 0 12px;color:#e25303;">Support Request ${escapeHtml(params.ticketId)}</h2>
      <p style="margin:0 0 6px;font-size:13px;"><strong>From:</strong> ${safeName} (${safeEmail})</p>
      <p style="margin:0 0 6px;font-size:13px;"><strong>Maple Handle:</strong> ${safeHandle}</p>
      <p style="margin:0 0 14px;font-size:13px;"><strong>Category:</strong> ${safeCat} · <strong>Subject:</strong> ${safeSubj}</p>
      <div style="padding:14px;background:#ffffff;border:1px solid #f4d3be;border-radius:8px;font-size:14px;line-height:1.6;">${safeMsg}</div>
    </div>`,
  });

  let confirmationSent = false;
  try {
    const confirmRes = await deliverEmail(config, {
      to: params.senderEmail,
      subject: `[${params.ticketId}] We received your Maple Support request`,
      previewUrl: `${params.baseUrl}/support`,
      text: `Hello ${params.senderName},\n\nWe received your support request (${params.ticketId}) under "${params.category}".\nSubject: ${params.subject}\n\nOur support team will reply to this email address shortly.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#fff7f2;border:1px solid #f4d3be;border-radius:12px;color:#1e293b;">
        <h2 style="margin:0 0 12px;color:#e25303;">Support Ticket Received (${escapeHtml(params.ticketId)})</h2>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello <strong>${safeName}</strong>, our Maple Client team received your <strong>${safeCat}</strong> request and will follow up at ${safeEmail}.</p>
        <p style="margin:0;font-size:12px;color:#64748b;">Subject: ${safeSubj}</p>
      </div>`,
    });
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
  const safeName = escapeHtml(params.recipientName);
  const safeReply = escapeHtml(params.replyMessage).replaceAll('\n', '<br />');
  const safeStaff = escapeHtml(params.staffHandle);

  return deliverEmail(config, {
    to: params.toEmail,
    subject: `Re: [${params.ticketId}] ${params.subject}`,
    previewUrl: `${params.baseUrl}/support`,
    text: `Hello ${params.recipientName},\n\nReply from Maple Staff (@${params.staffHandle}) regarding ticket ${params.ticketId}:\n\n${params.replyMessage}`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#fff7f2;border:1px solid #f4d3be;border-radius:12px;color:#1e293b;">
      <h2 style="margin:0 0 12px;color:#e25303;">Maple Support Update · ${escapeHtml(params.ticketId)}</h2>
      <p style="margin:0 0 14px;font-size:14px;">Hello <strong>${safeName}</strong>, Maple staff (<strong>@${safeStaff}</strong>) replied to your ticket:</p>
      <div style="padding:14px;background:#ffffff;border:1px solid #f4d3be;border-radius:8px;font-size:14px;line-height:1.6;">${safeReply}</div>
    </div>`,
  });
}
