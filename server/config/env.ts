import crypto from 'node:crypto';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  appUrl: string;
  sessionSecret: string;
  sessionSecretEphemeral: boolean;
  databaseUrl: string | null;
  databaseSsl: boolean;
  sqlitePath: string;
  discord: {
    clientId: string | null;
    clientSecret: string | null;
    redirectUri: string;
    configured: boolean;
    botSecret: string | null;
  };
  microsoft: {
    clientId: string | null;
    clientSecret: string | null;
    redirectUri: string;
    tenantId: string;
    configured: boolean;
  };
  email: {
    from: string;
    supportInbox: string;
    resendApiKey: string | null;
    smtpHost: string | null;
    smtpPort: number;
    smtpSecure: boolean;
    smtpUser: string | null;
    smtpPass: string | null;
    configured: boolean;
    provider: 'smtp' | 'resend' | 'unconfigured';
    allowDevPreview: boolean;
  };
  staff: {
    emails: string[];
    adminPasscode: string | null;
  };
}

let devEphemeralSecret: string | null = null;

const INSECURE_SECRET_VALUES = new Set([
  'my_session_secret',
  'changeme',
  'change-me',
  'secret',
  'default',
  'dev-secret',
  'test-secret',
  'maple-secret',
  'session-secret',
]);

function cleanEnv(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  return trimmed;
}

function isInsecureSecret(secret: string): boolean {
  if (secret.length < 32) return true;
  if (INSECURE_SECRET_VALUES.has(secret.toLowerCase())) return true;
  if (/^(.)\1+$/.test(secret)) return true;
  return false;
}

function getDevEphemeralSecret(): string {
  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralSecret;
}

export function loadServerConfig(): ServerConfig {
  const nodeEnv = cleanEnv(process.env.NODE_ENV) ?? 'development';
  const isProduction = nodeEnv === 'production';
  const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;

  const vercelHost = cleanEnv(process.env.VERCEL_URL);
  const rawAppUrl =
    cleanEnv(process.env.APP_URL) ??
    (vercelHost ? `https://${vercelHost}` : `http://localhost:${port}`);
  const appUrl = rawAppUrl.replace(/\/+$/, '');

  const configuredSessionSecret = cleanEnv(process.env.SESSION_SECRET);
  if (isProduction) {
    if (!configuredSessionSecret) {
      throw new Error(
        'FATAL: SESSION_SECRET must be set in production. Refusing to start without a persistent session secret.',
      );
    }
    if (isInsecureSecret(configuredSessionSecret)) {
      throw new Error(
        'FATAL: SESSION_SECRET is insecure (must be at least 32 high-entropy characters and not a placeholder). Refusing to start.',
      );
    }
  }

  const sessionSecret = configuredSessionSecret ?? getDevEphemeralSecret();
  const sessionSecretEphemeral = !configuredSessionSecret;

  const databaseUrl = cleanEnv(process.env.DATABASE_URL);
  const databaseSsl = cleanEnv(process.env.DATABASE_SSL) !== 'false';
  const sqlitePath =
    cleanEnv(process.env.MAPLE_DB_PATH) ??
    (process.env.VERCEL
      ? '/tmp/maple.sqlite'
      : path.resolve(process.cwd(), 'data', 'maple.sqlite'));

  const discordClientId = cleanEnv(process.env.DISCORD_CLIENT_ID);
  const discordClientSecret = cleanEnv(process.env.DISCORD_CLIENT_SECRET);
  const discordRedirectUri =
    cleanEnv(process.env.DISCORD_REDIRECT_URI) ?? `${appUrl}/api/auth/discord/callback`;
  const discordBotSecret = cleanEnv(process.env.DISCORD_BOT_SECRET);

  const msClientId = cleanEnv(process.env.MICROSOFT_CLIENT_ID);
  const msClientSecret = cleanEnv(process.env.MICROSOFT_CLIENT_SECRET);
  const msRedirectUri =
    cleanEnv(process.env.MICROSOFT_REDIRECT_URI) ?? `${appUrl}/api/auth/microsoft/callback`;
  const msTenantId = cleanEnv(process.env.MICROSOFT_TENANT_ID) ?? 'common';

  const smtpHost = cleanEnv(process.env.SMTP_HOST);
  const defaultSmtpPort = smtpHost === 'mail.privateemail.com' ? 465 : 587;
  const smtpPort = Number.parseInt(process.env.SMTP_PORT ?? String(defaultSmtpPort), 10) || defaultSmtpPort;
  const rawSmtpSecure = cleanEnv(process.env.SMTP_SECURE);
  const smtpSecure = rawSmtpSecure ? rawSmtpSecure === 'true' : smtpPort === 465;
  const smtpUser = cleanEnv(process.env.SMTP_USER);
  const smtpPass = cleanEnv(process.env.SMTP_PASS);
  const defaultFromAddress =
    smtpUser && smtpUser.includes('@') ? `Maple <${smtpUser}>` : 'Maple <support@mapleclient.net>';
  const emailFrom = cleanEnv(process.env.EMAIL_FROM) ?? defaultFromAddress;
  const supportInbox = cleanEnv(process.env.SUPPORT_INBOX_EMAIL) ?? smtpUser ?? 'support@mapleclient.net';

  // Never use RESEND_API_KEY when SMTP is configured.
  const resendApiKey = smtpHost ? null : cleanEnv(process.env.RESEND_API_KEY);

  const smtpConfigured = Boolean(
    smtpHost &&
      (smtpHost === 'mail.privateemail.com'
        ? smtpUser && smtpPass
        : smtpUser
          ? Boolean(smtpPass)
          : true),
  );
  const emailProvider: 'smtp' | 'resend' | 'unconfigured' = smtpHost
    ? smtpConfigured
      ? 'smtp'
      : 'unconfigured'
    : resendApiKey
      ? 'resend'
      : 'unconfigured';

  const rawStaffEmails = cleanEnv(process.env.STAFF_EMAILS) ?? '';
  const staffEmails = rawStaffEmails
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const adminPasscode = cleanEnv(process.env.ADMIN_STAFF_PASSCODE);

  return {
    port,
    nodeEnv,
    isProduction,
    appUrl,
    sessionSecret,
    sessionSecretEphemeral,
    databaseUrl,
    databaseSsl,
    sqlitePath,
    discord: {
      clientId: discordClientId,
      clientSecret: discordClientSecret,
      redirectUri: discordRedirectUri,
      configured: Boolean(discordClientId && discordClientSecret),
      botSecret: discordBotSecret,
    },
    microsoft: {
      clientId: msClientId,
      clientSecret: msClientSecret,
      redirectUri: msRedirectUri,
      tenantId: msTenantId,
      configured: Boolean(msClientId && msClientSecret),
    },
    email: {
      from: emailFrom,
      supportInbox,
      resendApiKey,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      configured: emailProvider !== 'unconfigured',
      provider: emailProvider,
      allowDevPreview: !isProduction && cleanEnv(process.env.ALLOW_DEV_EMAIL_PREVIEW) !== 'false',
    },
    staff: {
      emails: staffEmails,
      adminPasscode,
    },
  };
}
