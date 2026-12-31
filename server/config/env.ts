import crypto from 'node:crypto';
import path from 'node:path';
import {
  buildAllowedOriginHostSet,
  buildPanelHostSet,
  buildStoreHostSet,
  buildSupportHostSet,
  DEFAULT_PANEL_URL,
  DEFAULT_STORE_URL,
  DEFAULT_SUPPORT_URL,
  normalizeBaseUrl,
  parseHostList,
} from '../../shared/storeSurface.ts';

export type VercelDeploymentEnv = 'production' | 'preview' | 'development';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  isVercel?: boolean;
  vercelEnv?: VercelDeploymentEnv | null;
  databaseRequired?: boolean;
  appUrl: string;
  storeUrl?: string;
  storeHosts?: string[];
  panelUrl?: string;
  panelHosts?: string[];
  supportUrl?: string;
  supportHosts?: string[];
  allowedOriginHosts?: string[];
  assetCdnUrl?: string | null;
  approvedAssetCdnHosts?: string[];
  sessionSecret: string;
  sessionSecretEphemeral: boolean;
  databaseUrl: string | null;
  databaseSsl: boolean;
  sqlitePath: string | null;
  discord: {
    clientId: string | null;
    clientSecret: string | null;
    publicKey: string | null;
    redirectUri: string;
    configured: boolean;
    botSecret: string | null;
    botToken: string | null;
    guildId: string;
    testGuildId?: string | null;
    moderationDryRun?: boolean;
    discordLinkedRoleId: string | null;
    minecraftLinkedRoleId: string | null;
    maplePlusRoleId: string | null;
    guildJoinConfigured: boolean;
    botInteractionsConfigured: boolean;
  };
  microsoft: {
    clientId: string | null;
    clientSecret: string | null;
    redirectUri: string;
    tenantId: string;
    scope: string;
    configured: boolean;
    secretFormatLooksLikeId: boolean;
  };
  auth?: {
    enableLegacyPasswordAuth: boolean;
  };
  email: {
    from: string;
    supportInbox: string;
    smtpHost: string | null;
    smtpPort: number;
    smtpSecure: boolean;
    smtpUser: string | null;
    smtpPass: string | null;
    configured: boolean;
    provider: 'smtp' | 'unconfigured';
    allowDevPreview: boolean;
  };
  staff: {
    emails: string[];
    adminPasscode: string | null;
  };
  tebex: {
    publicToken: string | null;
    privateKey: string | null;
    webhookSecret: string | null;
    apiBaseUrl: string;
    verifyWebhookIp: boolean;
    packageMappings: Record<string, string>;
    configured: boolean;
    webhookConfigured: boolean;
  };
  support?: {
    cronSecret: string | null;
  };
  r2?: {
    accountId: string | null;
    accessKeyId: string | null;
    secretAccessKey: string | null;
    bucketName: string | null;
    publicBaseUrl: string | null;
    endpoint: string | null;
    configured: boolean;
    publicDeliveryConfigured: boolean;
  };
}

/** Returns true when an R2 bucket name clearly identifies a production environment. */
export function looksLikeProductionBucketName(rawName: string | null | undefined): boolean {
  const name = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
  return /(?:^|[._-])(?:prod|production)(?:$|[._-])/.test(name);
}

let devEphemeralSecret: string | null = null;
const DEFAULT_MAPLE_DISCORD_GUILD_ID = '1569124808476856412';
export const DEFAULT_MICROSOFT_SCOPE = 'openid XboxLive.signin';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

const PLACEHOLDER_DATABASE_URLS = new Set([
  'changeme',
  'your_database_url',
  'your-database-url',
  'postgres://user:password@host:5432/dbname',
  'postgresql://user:password@host:5432/dbname',
]);

function cleanEnv(value: string | undefined): string | null {
  if (!value) return null;
  let trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  return trimmed;
}

function isValidPostgresDatabaseUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  if (
    PLACEHOLDER_DATABASE_URLS.has(lower) ||
    lower.includes('placeholder') ||
    lower.includes('your_postgres') ||
    lower.includes('your_database')
  ) {
    return false;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return false;
    }
    const socketHost = parsed.searchParams.get('host');
    if (!parsed.hostname && !socketHost) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isInsecureSecret(secret: string): boolean {
  if (secret.length < 32) return true;
  if (INSECURE_SECRET_VALUES.has(secret.toLowerCase())) return true;
  if (/^(.)\1+$/.test(secret)) return true;
  return false;
}

function looksLikeMicrosoftSecretId(secret: string | null): boolean {
  if (!secret) return false;
  return UUID_PATTERN.test(secret);
}

export function normalizeMicrosoftScope(rawScope: string | null | undefined): string {
  const cleaned = cleanEnv(rawScope ?? undefined);
  if (!cleaned) return DEFAULT_MICROSOFT_SCOPE;

  const parts = cleaned
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  let includeXboxOfflineAccess = false;
  for (const part of parts) {
    if (part.toLowerCase() === 'xboxlive.offline_access') {
      includeXboxOfflineAccess = true;
    }
  }

  return includeXboxOfflineAccess
    ? `${DEFAULT_MICROSOFT_SCOPE} XboxLive.offline_access`
    : DEFAULT_MICROSOFT_SCOPE;
}

function getDevEphemeralSecret(): string {
  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralSecret;
}

function resolveCliPort(argv: string[]): number | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let raw: string | undefined;
    if (arg === '--port' || arg === '-p') {
      raw = argv[i + 1];
    } else if (arg.startsWith('--port=')) {
      raw = arg.slice('--port='.length);
    }
    if (raw) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        return parsed;
      }
    }
  }
  return null;
}

export function loadServerConfig(): ServerConfig {
  const nodeEnv = cleanEnv(process.env.NODE_ENV) ?? 'development';
  const isProduction = nodeEnv === 'production';
  const cliPort = resolveCliPort(process.argv.slice(2));
  const envPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  const port = cliPort ?? (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : 3000);

  const rawVercelFlag = cleanEnv(process.env.VERCEL);
  const rawVercelEnv = cleanEnv(process.env.VERCEL_ENV)?.toLowerCase() ?? null;
  const vercelEnv: VercelDeploymentEnv | null =
    rawVercelEnv === 'production' || rawVercelEnv === 'preview' || rawVercelEnv === 'development'
      ? rawVercelEnv
      : null;
  const isVercel = Boolean(
    (rawVercelFlag && rawVercelFlag !== '0' && rawVercelFlag.toLowerCase() !== 'false') ||
      vercelEnv !== null,
  );
  const isVercelProduction = vercelEnv === 'production';
  const isVercelPreview = vercelEnv === 'preview';
  const databaseRequired =
    isVercelProduction || isVercelPreview || (isVercel && vercelEnv !== 'development');

  const vercelHost = cleanEnv(process.env.VERCEL_URL);
  const rawAppUrl =
    cleanEnv(process.env.APP_URL) ??
    (vercelHost ? `https://${vercelHost}` : `http://localhost:${port}`);
  const appUrl = rawAppUrl.replace(/\/+$/, '');
  const rawStoreUrl = cleanEnv(process.env.MAPLE_STORE_URL) ?? cleanEnv(process.env.STORE_URL);
  const storeUrl = normalizeBaseUrl(rawStoreUrl, DEFAULT_STORE_URL);
  const extraStoreHosts = parseHostList(cleanEnv(process.env.MAPLE_STORE_HOSTS));
  const storeHosts = Array.from(
    buildStoreHostSet({
      storeUrl,
      extraStoreHosts,
      includeLocalDev: !isProduction,
    }),
  );
  const rawPanelUrl = cleanEnv(process.env.MAPLE_PANEL_URL) ?? cleanEnv(process.env.PANEL_URL);
  const panelUrl = normalizeBaseUrl(rawPanelUrl, DEFAULT_PANEL_URL);
  const extraPanelHosts = parseHostList(cleanEnv(process.env.MAPLE_PANEL_HOSTS));
  const panelHosts = Array.from(
    buildPanelHostSet({
      panelUrl,
      extraPanelHosts,
      includeLocalDev: !isProduction,
    }),
  );
  const rawSupportUrl = cleanEnv(process.env.MAPLE_SUPPORT_URL) ?? cleanEnv(process.env.SUPPORT_URL);
  const supportUrl = normalizeBaseUrl(rawSupportUrl, DEFAULT_SUPPORT_URL);
  const extraSupportHosts = parseHostList(cleanEnv(process.env.MAPLE_SUPPORT_HOSTS));
  const supportHosts = Array.from(
    buildSupportHostSet({
      supportUrl,
      extraSupportHosts,
      includeLocalDev: !isProduction,
    }),
  );
  const allowedOriginHosts = Array.from(
    buildAllowedOriginHostSet({
      appUrl,
      storeUrl,
      extraStoreHosts,
      panelUrl,
      extraPanelHosts,
      supportUrl,
      extraSupportHosts,
    }),
  );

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
  if (databaseRequired) {
    const deploymentLabel = isVercelProduction
      ? 'Vercel Production'
      : isVercelPreview
        ? 'Vercel Preview'
        : 'Vercel deployment';
    if (!databaseUrl) {
      throw new Error(
        `FATAL: DATABASE_URL must be set in ${deploymentLabel}. PostgreSQL is mandatory and SQLite fallback is disabled.`,
      );
    }
    if (!isValidPostgresDatabaseUrl(databaseUrl)) {
      throw new Error(
        `FATAL: DATABASE_URL is invalid in ${deploymentLabel} (must be a valid postgres:// or postgresql:// connection URL). Refusing to start.`,
      );
    }
  }

  const databaseSsl = cleanEnv(process.env.DATABASE_SSL) !== 'false';
  const sqlitePath = databaseRequired
    ? null
    : cleanEnv(process.env.MAPLE_DB_PATH) ??
      (isVercel ? '/tmp/maple.sqlite' : path.resolve(process.cwd(), 'data', 'maple.sqlite'));

  const discordClientId =
    cleanEnv(process.env.DISCORD_CLIENT_ID) ?? cleanEnv(process.env.DISCORD_APPLICATION_ID);
  const discordClientSecret = cleanEnv(process.env.DISCORD_CLIENT_SECRET);
  const discordPublicKey = cleanEnv(process.env.DISCORD_PUBLIC_KEY);
  const discordRedirectUri =
    cleanEnv(process.env.DISCORD_REDIRECT_URI) ?? `${appUrl}/api/auth/discord/callback`;
  const discordBotSecret = cleanEnv(process.env.DISCORD_BOT_SECRET);
  const rawDiscordBotToken = cleanEnv(process.env.DISCORD_BOT_TOKEN);
  const discordBotToken = rawDiscordBotToken
    ? rawDiscordBotToken.replace(/^Bot\s+/i, '').trim() || null
    : null;
  const discordGuildId = cleanEnv(process.env.DISCORD_GUILD_ID) ?? DEFAULT_MAPLE_DISCORD_GUILD_ID;
  const rawDiscordTestGuildId = cleanEnv(process.env.DISCORD_TEST_GUILD_ID);
  const discordTestGuildId = rawDiscordTestGuildId ? rawDiscordTestGuildId.trim() || null : null;
  const discordModerationDryRun =
    cleanEnv(process.env.DISCORD_MOD_DRY_RUN)?.toLowerCase() === 'true';
  const discordLinkedRoleId = cleanEnv(process.env.DISCORD_LINKED_ROLE_ID);
  const minecraftLinkedRoleId =
    cleanEnv(process.env.DISCORD_MINECRAFT_LINKED_ROLE_ID) ??
    cleanEnv(process.env.MINECRAFT_LINKED_ROLE_ID);
  const maplePlusRoleId = cleanEnv(process.env.DISCORD_MAPLE_PLUS_ROLE_ID);

  const msClientId = cleanEnv(process.env.MICROSOFT_CLIENT_ID);
  const msClientSecret = cleanEnv(process.env.MICROSOFT_CLIENT_SECRET);
  const msRedirectUri =
    cleanEnv(process.env.MICROSOFT_REDIRECT_URI) ?? `${appUrl}/api/auth/microsoft/callback`;
  const msTenantId = cleanEnv(process.env.MICROSOFT_TENANT_ID) ?? 'consumers';
  const msScope = normalizeMicrosoftScope(
    process.env.MICROSOFT_SCOPE ?? process.env.MICROSOFT_OAUTH_SCOPE,
  );
  const msSecretLooksLikeId = looksLikeMicrosoftSecretId(msClientSecret);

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

  const requiresSmtpAuth =
    smtpHost === 'mail.privateemail.com' ||
    smtpHost === 'smtp.gmail.com' ||
    Boolean(smtpUser);
  const smtpConfigured = Boolean(
    smtpHost && (requiresSmtpAuth ? Boolean(smtpUser && smtpPass) : true),
  );
  const emailProvider: 'smtp' | 'unconfigured' = smtpConfigured ? 'smtp' : 'unconfigured';

  const rawStaffEmails = cleanEnv(process.env.STAFF_EMAILS) ?? '';
  const staffEmails = rawStaffEmails
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const adminPasscode = cleanEnv(process.env.ADMIN_STAFF_PASSCODE);

  const isPlaceholderPackageId = (val: string | null): boolean => {
    if (!val) return true;
    const lower = val.toLowerCase();
    return (
      lower === '0' ||
      lower === 'todo' ||
      lower.includes('placeholder') ||
      lower.includes('your_') ||
      lower.includes('example') ||
      lower.includes('changeme')
    );
  };

  const tebexPublicToken = cleanEnv(process.env.TEBEX_PUBLIC_TOKEN);
  const tebexPrivateKey = cleanEnv(process.env.TEBEX_PRIVATE_KEY);
  const tebexWebhookSecret = cleanEnv(process.env.TEBEX_WEBHOOK_SECRET);
  const tebexApiBaseUrl = (
    cleanEnv(process.env.TEBEX_HEADLESS_API_URL) ?? 'https://headless.tebex.io/api'
  ).replace(/\/+$/, '');
  const tebexVerifyWebhookIp = cleanEnv(process.env.TEBEX_VERIFY_WEBHOOK_IP) === 'true';

  const tebexPackageMappings: Record<string, string> = {};
  const registerPkgMapping = (productId: string, rawPkgId: string | null | undefined) => {
    const cleaned = cleanEnv(rawPkgId ?? undefined);
    if (cleaned && !isPlaceholderPackageId(cleaned)) {
      tebexPackageMappings[productId] = cleaned;
    }
  };

  const rawMapJson = cleanEnv(process.env.TEBEX_PACKAGE_MAP_JSON);
  if (rawMapJson) {
    try {
      const parsed = JSON.parse(rawMapJson) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' || typeof v === 'number') {
            registerPkgMapping(k.trim(), String(v));
          }
        }
      }
    } catch {
      console.warn('[Maple Tebex] Ignoring malformed TEBEX_PACKAGE_MAP_JSON.');
    }
  }

  registerPkgMapping(
    'bundle-1200',
    process.env.TEBEX_PACKAGE_BUNDLE_1200 ||
      process.env.TEBEX_PACKAGE_SHARDS_1200 ||
      process.env.TEBEX_PACKAGE_1200,
  );
  registerPkgMapping(
    'bundle-3000',
    process.env.TEBEX_PACKAGE_BUNDLE_3000 ||
      process.env.TEBEX_PACKAGE_SHARDS_3000 ||
      process.env.TEBEX_PACKAGE_3000,
  );
  registerPkgMapping(
    'bundle-6000',
    process.env.TEBEX_PACKAGE_BUNDLE_6000 ||
      process.env.TEBEX_PACKAGE_SHARDS_6000 ||
      process.env.TEBEX_PACKAGE_6000,
  );
  registerPkgMapping(
    'bundle-12000',
    process.env.TEBEX_PACKAGE_BUNDLE_12000 ||
      process.env.TEBEX_PACKAGE_SHARDS_12000 ||
      process.env.TEBEX_PACKAGE_12000,
  );
  registerPkgMapping('maple-plus-3m', process.env.TEBEX_PACKAGE_MAPLE_PLUS_3M);
  registerPkgMapping('maple-plus-6m', process.env.TEBEX_PACKAGE_MAPLE_PLUS_6M);
  registerPkgMapping('maple-plus-12m', process.env.TEBEX_PACKAGE_MAPLE_PLUS_12M);

  const rawAssetCdnUrl = cleanEnv(process.env.MAPLE_ASSET_CDN_URL);
  let assetCdnUrl: string | null = null;
  if (rawAssetCdnUrl) {
    try {
      const parsedCdn = new URL(rawAssetCdnUrl);
      if (parsedCdn.protocol === 'https:' || parsedCdn.protocol === 'http:') {
        assetCdnUrl = rawAssetCdnUrl.replace(/\/+$/, '');
      }
    } catch {
      console.warn('[Maple Config] Ignoring malformed MAPLE_ASSET_CDN_URL.');
    }
  }
  const rawApprovedCdnHosts = cleanEnv(process.env.APPROVED_ASSET_CDN_HOSTS) ?? '';
  const approvedHostSet = new Set<string>([
    'mapleclient.net',
    'www.mapleclient.net',
    'store.mapleclient.net',
    'panel.mapleclient.net',
    'support.mapleclient.net',
    'cdn.mapleclient.net',
  ]);
  try {
    const appHost = new URL(appUrl).hostname.toLowerCase();
    if (appHost) approvedHostSet.add(appHost);
  } catch {
    // ignore
  }
  if (assetCdnUrl) {
    try {
      const cdnHost = new URL(assetCdnUrl).hostname.toLowerCase();
      if (cdnHost) approvedHostSet.add(cdnHost);
    } catch {
      // ignore
    }
  }
  for (const h of rawApprovedCdnHosts.split(',')) {
    const cleanHost = h.trim().toLowerCase();
    if (cleanHost) approvedHostSet.add(cleanHost);
  }

  const isPlaceholderR2Value = (val: string | null): boolean => {
    if (!val) return true;
    const lower = val.toLowerCase();
    return (
      lower === 'changeme' ||
      lower.includes('placeholder') ||
      lower.includes('your_') ||
      lower.includes('your-') ||
      lower.includes('example')
    );
  };

  type R2EnvPrefix = 'R2_PRODUCTION_' | 'R2_PREVIEW_' | 'R2_';
  const readR2EnvGroup = (prefix: R2EnvPrefix) => ({
    prefix,
    accountId: cleanEnv(process.env[`${prefix}ACCOUNT_ID`]),
    accessKeyId: cleanEnv(process.env[`${prefix}ACCESS_KEY_ID`]),
    secretAccessKey: cleanEnv(process.env[`${prefix}SECRET_ACCESS_KEY`]),
    bucketName: cleanEnv(process.env[`${prefix}BUCKET_NAME`]),
    publicBaseUrl: cleanEnv(process.env[`${prefix}PUBLIC_BASE_URL`]),
  });
  const hasAnyR2Value = (group: ReturnType<typeof readR2EnvGroup>): boolean =>
    Boolean(
      group.accountId ||
        group.accessKeyId ||
        group.secretAccessKey ||
        group.bucketName ||
        group.publicBaseUrl,
    );

  // Select environment-specific R2 profile without cross-mixing credentials or URLs.
  // Note: Vercel Preview sets NODE_ENV=production, so check VERCEL_ENV before NODE_ENV.
  const preferredR2Prefix: R2EnvPrefix = isVercelPreview
    ? 'R2_PREVIEW_'
    : isVercelProduction || (!isVercel && isProduction)
      ? 'R2_PRODUCTION_'
      : 'R2_';
  const preferredR2Group = readR2EnvGroup(preferredR2Prefix);
  const selectedR2Group =
    preferredR2Prefix !== 'R2_' && hasAnyR2Value(preferredR2Group)
      ? preferredR2Group
      : readR2EnvGroup('R2_');

  const rawR2AccountId = selectedR2Group.accountId;
  const rawR2AccessKeyId = selectedR2Group.accessKeyId;
  const rawR2SecretAccessKey = selectedR2Group.secretAccessKey;
  const rawR2BucketName = selectedR2Group.bucketName;
  const rawR2PublicBaseUrl = selectedR2Group.publicBaseUrl;
  const r2PublicBaseUrlEnvName = `${selectedR2Group.prefix}PUBLIC_BASE_URL`;

  const r2AccountId =
    rawR2AccountId && !isPlaceholderR2Value(rawR2AccountId) && /^[a-zA-Z0-9_-]{8,64}$/.test(rawR2AccountId)
      ? rawR2AccountId
      : null;
  const r2AccessKeyId =
    rawR2AccessKeyId && !isPlaceholderR2Value(rawR2AccessKeyId) ? rawR2AccessKeyId : null;
  const r2SecretAccessKey =
    rawR2SecretAccessKey && !isPlaceholderR2Value(rawR2SecretAccessKey) ? rawR2SecretAccessKey : null;
  const r2BucketName =
    rawR2BucketName && !isPlaceholderR2Value(rawR2BucketName) && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(rawR2BucketName)
      ? rawR2BucketName
      : null;

  let r2PublicBaseUrl: string | null = null;
  if (rawR2PublicBaseUrl && !isPlaceholderR2Value(rawR2PublicBaseUrl)) {
    try {
      const parsedR2Public = new URL(rawR2PublicBaseUrl);
      if (parsedR2Public.protocol === 'https:' || (!isProduction && parsedR2Public.protocol === 'http:')) {
        r2PublicBaseUrl = rawR2PublicBaseUrl.replace(/\/+$/, '');
        if (parsedR2Public.hostname) {
          approvedHostSet.add(parsedR2Public.hostname.toLowerCase());
        }
      } else {
        console.warn(`[Maple R2] Ignoring ${r2PublicBaseUrlEnvName} because HTTPS is required in production.`);
      }
    } catch {
      console.warn(`[Maple R2] Ignoring malformed ${r2PublicBaseUrlEnvName}.`);
    }
  }

  const r2Endpoint = r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : null;
  const r2Configured = Boolean(r2AccountId && r2AccessKeyId && r2SecretAccessKey && r2BucketName && r2Endpoint);
  const r2PublicDeliveryConfigured = Boolean(r2Configured && r2PublicBaseUrl);

  return {
    port,
    nodeEnv,
    isProduction,
    isVercel,
    vercelEnv,
    databaseRequired,
    appUrl,
    storeUrl,
    storeHosts,
    panelUrl,
    panelHosts,
    supportUrl,
    supportHosts,
    allowedOriginHosts,
    assetCdnUrl,
    approvedAssetCdnHosts: Array.from(approvedHostSet),
    sessionSecret,
    sessionSecretEphemeral,
    databaseUrl,
    databaseSsl,
    sqlitePath,
    discord: {
      clientId: discordClientId,
      clientSecret: discordClientSecret,
      publicKey: discordPublicKey,
      redirectUri: discordRedirectUri,
      configured: Boolean(discordClientId && discordClientSecret),
      botSecret: discordBotSecret,
      botToken: discordBotToken,
      guildId: discordGuildId,
      testGuildId: discordTestGuildId,
      moderationDryRun: discordModerationDryRun,
      discordLinkedRoleId,
      minecraftLinkedRoleId,
      maplePlusRoleId,
      guildJoinConfigured: Boolean(
        discordClientId && discordClientSecret && discordBotToken && discordGuildId,
      ),
      botInteractionsConfigured: Boolean(discordClientId && discordPublicKey && discordBotToken),
    },
    microsoft: {
      clientId: msClientId,
      clientSecret: msClientSecret,
      redirectUri: msRedirectUri,
      tenantId: msTenantId,
      scope: msScope,
      configured: Boolean(msClientId && msClientSecret),
      secretFormatLooksLikeId: msSecretLooksLikeId,
    },
    auth: {
      enableLegacyPasswordAuth:
        cleanEnv(process.env.MAPLE_ENABLE_LEGACY_PASSWORD_AUTH)?.toLowerCase() === 'true',
    },
    email: {
      from: emailFrom,
      supportInbox,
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
    tebex: {
      publicToken: tebexPublicToken,
      privateKey: tebexPrivateKey,
      webhookSecret: tebexWebhookSecret,
      apiBaseUrl: tebexApiBaseUrl,
      verifyWebhookIp: tebexVerifyWebhookIp,
      packageMappings: tebexPackageMappings,
      configured: Boolean(tebexPublicToken && tebexPrivateKey),
      webhookConfigured: Boolean(tebexWebhookSecret),
    },
    support: {
      cronSecret: cleanEnv(process.env.SUPPORT_CRON_SECRET) ?? cleanEnv(process.env.CRON_SECRET),
    },
    r2: {
      accountId: r2AccountId,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
      bucketName: r2BucketName,
      publicBaseUrl: r2PublicBaseUrl,
      endpoint: r2Endpoint,
      configured: r2Configured,
      publicDeliveryConfigured: r2PublicDeliveryConfigured,
    },
  };
}
