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
