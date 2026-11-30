import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  generateRandomToken,
  generateUserId,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto.ts';

export type MapleUserRole = 'player' | 'moderator' | 'staff' | 'admin';
export type MapleAccountStatus = 'active' | 'suspended' | 'banned';
export type MaplePlusPlanId = '3m' | '6m' | '12m';

export const MAPLE_PLUS_PLAN_CONFIG: Record<
  MaplePlusPlanId,
  {
    id: MaplePlusPlanId;
    label: string;
    months: number;
    durationDays: number;
    totalPriceCents: number;
    bundleName: string;
  }
> = {
  '3m': {
    id: '3m',
    label: '3 Months',
    months: 3,
    durationDays: 90,
    totalPriceCents: 1797,
    bundleName: 'Maple+ (3 Months)',
  },
  '6m': {
    id: '6m',
    label: '6 Months',
    months: 6,
    durationDays: 180,
    totalPriceCents: 3234,
    bundleName: 'Maple+ (6 Months)',
  },
  '12m': {
    id: '12m',
    label: '12 Months',
    months: 12,
    durationDays: 365,
    totalPriceCents: 4788,
    bundleName: 'Maple+ (12 Months)',
  },
};

export type DiscordGuildJoinStatus =
  | 'joined'
  | 'already_member'
  | 'authorization_required'
  | 'failed';

export interface AccountView {
  id: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  betaAccess: boolean;
  maplePlus: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  createdAtIso: string;
  authProviders: {
    provider: 'email' | 'discord' | 'microsoft';
    providerSubjectLabel: string;
    verified: boolean;
    addedAtIso: string;
  }[];
  linkedDiscord: {
    discordUserId: string;
    username: string;
    globalName: string;
    avatarUrl: string | null;
    linkedAtIso: string;
    guildMemberVerified: boolean;
    guildsJoinAuthorized: boolean;
    guildJoinStatus: DiscordGuildJoinStatus;
    guildJoinError: string | null;
    guildJoinUpdatedAtIso: string | null;
  } | null;
  linkedMinecraft: {
    minecraftUuid: string;
    currentUsername: string;
    skinPreviewUrl: string;
    skinVariant: 'classic' | 'slim';
    verifiedAtIso: string;
    ownershipVerifiedViaMicrosoft: boolean;
  } | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  ownedCosmetics: {
    cosmeticId: string;
    cosmeticName: string;
    grantedAtIso: string;
  }[];
}

interface UserRow extends Record<string, unknown> {
  id: string;
  handle: string;
  handle_lower: string;
  primary_email: string | null;
  primary_email_lower: string | null;
  email_verified: number | boolean;
  role: string;
  account_status: string;
  beta_access: number | boolean;
  maple_plus: number | boolean;
  maple_plus_plan_id: string | null;
  maple_plus_expires_at: string | null;
  shards_balance: number;
  pending_shards_balance: number;
  created_at: string;
  updated_at: string;
}

interface AuthIdentityRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  provider: 'email' | 'discord' | 'microsoft';
  provider_subject: string;
  provider_label: string;
  password_hash: string | null;
  verified: number | boolean;
  created_at: string;
}

interface DiscordLinkRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  discord_user_id: string;
  username: string;
  global_name: string;
  avatar_url: string | null;
  guild_member_verified: number | boolean;
  guilds_join_authorized: number | boolean;
  guild_join_status: string | null;
  guild_join_error: string | null;
  guild_join_updated_at: string | null;
  linked_at: string;
}

interface MinecraftLinkRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  microsoft_subject: string;
  minecraft_uuid: string;
  current_username: string;
  skin_url: string;
  skin_variant: string;
  ownership_verified: number | boolean;
  verified_at: string;
}

interface SessionJoinRow extends Record<string, unknown> {
  session_id: string;
  user_id: string;
  expires_at: string;
  revoked_at: string | null;
}

interface OAuthStateRow extends Record<string, unknown> {
  state_hash: string;
  provider: 'discord' | 'microsoft';
  mode: 'login' | 'link';
  code_verifier_enc: string;
  user_id: string | null;
  session_binding_hash: string;
  redirect_uri: string;
  expires_at: string;
  consumed_at: string | null;
}

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
export const EMAIL_VERIFY_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
export const PASSWORD_RESET_TTL_MS = 1000 * 60 * 30; // 30 minutes
export const OAUTH_STATE_TTL_MS = 1000 * 60 * 10; // 10 minutes

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function isValidHandle(handle: string): boolean {
  return handle.length >= 3 && handle.length <= 24 && /^[a-zA-Z0-9_.-]+$/.test(handle);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function validatePasswordPolicy(password: string): {ok: true} | {ok: false; error: string} {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return {ok: false, error: 'Password must be between 8 and 128 characters.'};
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return {
      ok: false,
      error: 'Password must include at least one special character (e.g. !@#$%^&*).',
    };
  }
  return {ok: true};
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function normalizeRole(raw: unknown): MapleUserRole {
  if (raw === 'admin' || raw === 'staff' || raw === 'moderator') return raw;
  return 'player';
}

function normalizeStatus(raw: unknown): MapleAccountStatus {
  if (raw === 'suspended' || raw === 'banned') return raw;
  return 'active';
}

export function isStaffRole(role: MapleUserRole): boolean {
  return role === 'admin' || role === 'staff' || role === 'moderator';
}

function normalizeGuildJoinStatus(raw: unknown, guildVerified: boolean): DiscordGuildJoinStatus {
  if (
    raw === 'joined' ||
    raw === 'already_member' ||
    raw === 'authorization_required' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return guildVerified ? 'already_member' : 'authorization_required';
}

export function normalizeMaplePlusPlanId(raw: unknown): MaplePlusPlanId | null {
  if (raw === '3m' || raw === '6m' || raw === '12m') return raw;
  return null;
}

export function isMaplePlusActive(
  expiresAtIso: string | null | undefined,
  maplePlusFlag?: number | boolean | null,
): boolean {
  if (maplePlusFlag !== undefined && maplePlusFlag !== null && !toBool(maplePlusFlag)) {
    return false;
  }
  if (!expiresAtIso) {
    return maplePlusFlag !== undefined && maplePlusFlag !== null ? toBool(maplePlusFlag) : false;
  }
  const parsed = Date.parse(expiresAtIso);
  return Number.isFinite(parsed) && parsed > Date.now();
}

export async function resolveEmailGrantedRole(
  exec: SqlExecutor,
  emailLower: string,
  staffEmails?: string[],
): Promise<MapleUserRole | null> {
  if (staffEmails && staffEmails.includes(emailLower)) {
    return 'admin';
  }
  const grantRow = await exec.queryOne<{role: string}>(
    `SELECT role FROM panel_access_emails WHERE email_lower = $1`,
    [emailLower],
  );
  if (!grantRow) return null;
  const normalized = normalizeRole(grantRow.role);
  return isStaffRole(normalized) ? normalized : null;
}

export async function getAccountViewByUserId(
  exec: SqlExecutor,
  userId: string,
): Promise<AccountView | null> {
  const user = await exec.queryOne<UserRow>(
    `SELECT id, handle, handle_lower, primary_email, primary_email_lower, email_verified,
            role, account_status, beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
            shards_balance, pending_shards_balance, created_at, updated_at
     FROM maple_users
     WHERE id = $1`,
    [userId],
  );
  if (!user) return null;

  const authIdentities = await exec.queryAll<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, verified, created_at
     FROM auth_identities
     WHERE user_id = $1
     ORDER BY created_at ASC`,
    [userId],
  );

  const discordLink = await exec.queryOne<DiscordLinkRow>(
    `SELECT id, user_id, discord_user_id, username, global_name, avatar_url,
            guild_member_verified, guilds_join_authorized, guild_join_status,
            guild_join_error, guild_join_updated_at, linked_at
     FROM linked_discord_identities
     WHERE user_id = $1`,
    [userId],
  );

  const minecraftLink = await exec.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url,
            skin_variant, ownership_verified, verified_at
     FROM linked_minecraft_identities
     WHERE user_id = $1`,
    [userId],
  );

  const ownedCosmeticsRows = await exec
    .queryAll<{cosmetic_id: string; cosmetic_name: string; granted_at: string}>(
      `SELECT cosmetic_id, cosmetic_name, granted_at
       FROM owned_cosmetics
       WHERE user_id = $1 AND status = 'active'
       ORDER BY granted_at DESC`,
      [userId],
    )
    .catch(() => []);

  const discordGuildVerified = discordLink ? toBool(discordLink.guild_member_verified) : false;
  const maplePlusActive = isMaplePlusActive(user.maple_plus_expires_at, user.maple_plus);
  const maplePlusPlanId = maplePlusActive ? normalizeMaplePlusPlanId(user.maple_plus_plan_id) : null;

  return {
    id: user.id,
    handle: user.handle,
    email: user.primary_email,
    emailVerified: toBool(user.email_verified),
    role: normalizeRole(user.role),
    accountStatus: normalizeStatus(user.account_status),
    betaAccess: toBool(user.beta_access),
    maplePlus: maplePlusActive,
    maplePlusActive,
    maplePlusPlanId,
    maplePlusExpiresAtIso: maplePlusActive ? user.maple_plus_expires_at : null,
    createdAtIso: user.created_at,
    authProviders: authIdentities.map((row) => ({
      provider: row.provider,
      providerSubjectLabel: row.provider_label,
      verified: toBool(row.verified),
      addedAtIso: row.created_at,
    })),
    linkedDiscord: discordLink
      ? {
          discordUserId: discordLink.discord_user_id,
          username: discordLink.username,
          globalName: discordLink.global_name,
          avatarUrl: discordLink.avatar_url,
          linkedAtIso: discordLink.linked_at,
          guildMemberVerified: discordGuildVerified,
          guildsJoinAuthorized: toBool(discordLink.guilds_join_authorized),
          guildJoinStatus: normalizeGuildJoinStatus(
            discordLink.guild_join_status,
            discordGuildVerified,
          ),
          guildJoinError: discordLink.guild_join_error ?? null,
          guildJoinUpdatedAtIso: discordLink.guild_join_updated_at ?? null,
        }
      : null,
    linkedMinecraft: minecraftLink
      ? {
          minecraftUuid: minecraftLink.minecraft_uuid,
          currentUsername: minecraftLink.current_username,
          skinPreviewUrl: minecraftLink.skin_url,
          skinVariant: minecraftLink.skin_variant === 'slim' ? 'slim' : 'classic',
          verifiedAtIso: minecraftLink.verified_at,
          ownershipVerifiedViaMicrosoft: toBool(minecraftLink.ownership_verified),
        }
      : null,
    shardsBalance: Number(user.shards_balance ?? 0),
    pendingShardsBalance: Number(user.pending_shards_balance ?? 0),
    ownedCosmetics: ownedCosmeticsRows.map((c) => ({
      cosmeticId: c.cosmetic_id,
      cosmeticName: c.cosmetic_name,
      grantedAtIso: c.granted_at,
    })),
  };
}

export async function createSession(
  db: MapleDatabase,
  userId: string,
  meta: {userAgent?: string; ipAddress?: string},
): Promise<{token: string; expiresAtIso: string}> {
  const token = generateRandomToken(32);
  const tokenHash = sha256Hex(token);
  const now = new Date();
  const expiresAtIso = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const id = `sess_${crypto.randomUUID().replace(/-/g, '')}`;

  await db.execute(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at, last_seen_at)
     VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8)`,
    [
      id,
      userId,
      tokenHash,
      expiresAtIso,
      (meta.userAgent ?? '').slice(0, 250),
      (meta.ipAddress ?? '').slice(0, 80),
      now.toISOString(),
      now.toISOString(),
    ],
  );

  return {token, expiresAtIso};
}

export async function resolveSession(
  db: MapleDatabase,
  rawToken: string | undefined,
): Promise<{sessionId: string; userId: string; account: AccountView} | null> {
  if (!rawToken || rawToken.length < 20) return null;
  const tokenHash = sha256Hex(rawToken);
  const session = await db.queryOne<SessionJoinRow>(
    `SELECT id AS session_id, user_id, expires_at, revoked_at
     FROM sessions
     WHERE token_hash = $1`,
    [tokenHash],
  );
  if (!session) return null;
  if (session.revoked_at) return null;
  if (Date.parse(session.expires_at) <= Date.now()) {
    return null;
  }

  const account = await getAccountViewByUserId(db, session.user_id);
  if (!account || account.accountStatus !== 'active') return null;

  await db.execute(`UPDATE sessions SET last_seen_at = $1 WHERE id = $2`, [
    new Date().toISOString(),
    session.session_id,
  ]);

  return {sessionId: session.session_id, userId: session.user_id, account};
}

export async function revokeSessionByToken(db: MapleDatabase, rawToken: string): Promise<void> {
  if (!rawToken) return;
  await db.execute(`UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`, [
    new Date().toISOString(),
    sha256Hex(rawToken),
  ]);
}

export async function revokeAllUserSessions(
  db: MapleDatabase,
  userId: string,
  exceptSessionId?: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (exceptSessionId) {
    await db.execute(
      `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
      [nowIso, userId, exceptSessionId],
    );
    return;
  }
  await db.execute(`UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`, [
    nowIso,
    userId,
  ]);
}

export async function registerWithEmail(
  db: MapleDatabase,
  input: {handle?: string; email: string; password: string; staffEmails?: string[]},
): Promise<
  | {ok: true; account: AccountView; verificationToken: string}
  | {ok: false; status: number; error: string}
> {
  const email = input.email.trim();
  const emailLower = email.toLowerCase();

  if (!isValidEmail(emailLower)) {
    return {ok: false, status: 400, error: 'Please enter a valid email address.'};
  }
  const passwordCheck = validatePasswordPolicy(input.password);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  let handle = normalizeHandle(input.handle ?? '');
  if (handle) {
    if (!isValidHandle(handle)) {
      return {
        ok: false,
        status: 400,
        error: 'Handle must be 3–24 characters using letters, numbers, underscores, hyphens, or periods.',
      };
    }
    const existingHandle = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE handle_lower = $1`,
      [handle.toLowerCase()],
    );
    if (existingHandle) {
      return {ok: false, status: 409, error: 'That Maple handle is already taken.'};
    }
  } else {
    handle = await generateUniqueHandleFromSeed(db, emailLower.split('@')[0] || 'MaplePlayer');
  }

  const existingEmail = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE primary_email_lower = $1`,
    [emailLower],
  );
  if (existingEmail) {
    return {ok: false, status: 409, error: 'An account with this email address already exists.'};
  }

  const passwordHash = await hashPassword(input.password);
  const verificationToken = generateRandomToken(32);
  const verificationHash = sha256Hex(verificationToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const verifyExpiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();
  const grantedRole = await resolveEmailGrantedRole(db, emailLower, input.staffEmails);
  const initialRole: MapleUserRole = grantedRole ?? 'player';

  const userId = generateUserId();
  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, role, account_status, beta_access, shards_balance, pending_shards_balance, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, 'active', 0, 0, 0, $7, $8)`,
      [userId, handle, handle.toLowerCase(), email, emailLower, initialRole, nowIso, nowIso],
    );

    await tx.execute(
      `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
       VALUES ($1, $2, 'email', $3, $4, $5, 0, $6, $7)`,
      [`auth_${crypto.randomUUID().replace(/-/g, '')}`, userId, emailLower, emailLower, passwordHash, nowIso, nowIso],
    );

    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [`ver_${crypto.randomUUID().replace(/-/g, '')}`, userId, emailLower, verificationHash, verifyExpiresIso, nowIso],
    );
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) {
    return {ok: false, status: 500, error: 'Failed to initialize Maple Account.'};
  }
  return {ok: true, account, verificationToken};
}

export async function loginWithEmail(
  db: MapleDatabase,
  input: {email: string; password: string; staffEmails?: string[]},
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const emailLower = input.email.trim().toLowerCase();
  if (!isValidEmail(emailLower) || !input.password) {
    return {ok: false, status: 400, error: 'Enter your email address and password.'};
  }

  const identity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE provider = 'email' AND provider_subject = $1`,
    [emailLower],
  );

  if (!identity || !identity.password_hash) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }

  const valid = await verifyPassword(input.password, identity.password_hash);
  if (!valid) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }

  const grantedRole = await resolveEmailGrantedRole(db, emailLower, input.staffEmails);
  if (grantedRole) {
    await db.execute(
      `UPDATE maple_users SET role = $1, updated_at = $2 WHERE id = $3 AND role = 'player'`,
      [grantedRole, new Date().toISOString(), identity.user_id],
    );
  }

  const account = await getAccountViewByUserId(db, identity.user_id);
  if (!account) {
    return {ok: false, status: 401, error: 'Invalid email or password.'};
  }
  if (account.accountStatus !== 'active') {
    return {
      ok: false,
      status: 403,
      error: `This Maple Account is ${account.accountStatus}. Contact Maple support for assistance.`,
    };
  }
  return {ok: true, account};
}

export async function verifyEmailToken(
  db: MapleDatabase,
  rawToken: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16) {
    return {ok: false, status: 400, error: 'Invalid verification token.'};
  }
  const tokenHash = sha256Hex(trimmed);
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    email_lower: string;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, email_lower, expires_at, consumed_at
     FROM email_verifications
     WHERE token_hash = $1`,
    [tokenHash],
  );

  if (!record || record.consumed_at) {
    return {ok: false, status: 400, error: 'This verification link is invalid or has already been used.'};
  }
  if (Date.parse(record.expires_at) <= Date.now()) {
    return {ok: false, status: 400, error: 'This verification link has expired. Request a new one.'};
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE email_verifications SET consumed_at = $1 WHERE id = $2`, [
      nowIso,
      record.id,
    ]);
    await tx.execute(
      `UPDATE maple_users SET email_verified = 1, updated_at = $1 WHERE id = $2 AND primary_email_lower = $3`,
      [nowIso, record.user_id, record.email_lower],
    );
    await tx.execute(
      `UPDATE auth_identities SET verified = 1, updated_at = $1 WHERE user_id = $2 AND provider = 'email' AND provider_subject = $3`,
      [nowIso, record.user_id, record.email_lower],
    );
  });

  const account = await getAccountViewByUserId(db, record.user_id);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  return {ok: true, account};
}

export async function issueEmailVerification(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; email: string; handle: string; token: string} | {ok: false; status: number; error: string}> {
  const user = await db.queryOne<UserRow>(
    `SELECT id, handle, primary_email, primary_email_lower, email_verified FROM maple_users WHERE id = $1`,
    [userId],
  );
  if (!user || !user.primary_email || !user.primary_email_lower) {
    return {ok: false, status: 400, error: 'No email address is attached to this Maple Account.'};
  }
  if (toBool(user.email_verified)) {
    return {ok: false, status: 400, error: 'Your email address is already verified.'};
  }

  const token = generateRandomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE email_verifications SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, user.id],
    );
    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [`ver_${crypto.randomUUID().replace(/-/g, '')}`, user.id, user.primary_email_lower, sha256Hex(token), expiresIso, nowIso],
    );
  });

  return {ok: true, email: user.primary_email, handle: user.handle, token};
}

export async function createPasswordResetRequest(
  db: MapleDatabase,
  rawEmail: string,
): Promise<{found: true; email: string; handle: string; token: string} | {found: false}> {
  const emailLower = rawEmail.trim().toLowerCase();
  if (!isValidEmail(emailLower)) return {found: false};

  const identity = await db.queryOne<{user_id: string; handle: string; primary_email: string}>(
    `SELECT ai.user_id, u.handle, u.primary_email
     FROM auth_identities ai
     INNER JOIN maple_users u ON u.id = ai.user_id
     WHERE ai.provider = 'email' AND ai.provider_subject = $1`,
    [emailLower],
  );
  if (!identity || !identity.primary_email) {
    return {found: false};
  }

  const token = generateRandomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + PASSWORD_RESET_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE password_resets SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, identity.user_id],
    );
    await tx.execute(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, NULL, $5)`,
      [`rst_${crypto.randomUUID().replace(/-/g, '')}`, identity.user_id, sha256Hex(token), expiresIso, nowIso],
    );
  });

  return {found: true, email: identity.primary_email, handle: identity.handle, token};
}

export async function resetPasswordWithToken(
  db: MapleDatabase,
  input: {token: string; newPassword: string},
): Promise<{ok: true; userId: string} | {ok: false; status: number; error: string}> {
  if (!input.token || input.token.length < 16) {
    return {ok: false, status: 400, error: 'Invalid password reset token.'};
  }
  const passwordCheck = validatePasswordPolicy(input.newPassword);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  const tokenHash = sha256Hex(input.token.trim());
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    consumed_at: string | null;
  }>(
    `SELECT id, user_id, expires_at, consumed_at
     FROM password_resets
     WHERE token_hash = $1`,
    [tokenHash],
  );

  if (!record || record.consumed_at) {
    return {ok: false, status: 400, error: 'This password reset link is invalid or has already been used.'};
  }
  if (Date.parse(record.expires_at) <= Date.now()) {
    return {ok: false, status: 400, error: 'This password reset link has expired.'};
  }

  const newHash = await hashPassword(input.newPassword);
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE password_resets SET consumed_at = $1 WHERE id = $2`, [
      nowIso,
      record.id,
    ]);
    await tx.execute(
      `UPDATE auth_identities SET password_hash = $1, updated_at = $2 WHERE user_id = $3 AND provider = 'email'`,
      [newHash, nowIso, record.user_id],
    );
    await tx.execute(
      `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
      [nowIso, record.user_id],
    );
  });

  return {ok: true, userId: record.user_id};
}

export async function changeOrSetEmailPassword(
  db: MapleDatabase,
  input: {
    userId: string;
    currentPassword?: string;
    newPassword: string;
    emailForOAuthOnlyAccount?: string;
    currentSessionId?: string;
  },
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const passwordCheck = validatePasswordPolicy(input.newPassword);
  if (!passwordCheck.ok) {
    return {ok: false, status: 400, error: passwordCheck.error};
  }

  const emailIdentity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE user_id = $1 AND provider = 'email'`,
    [input.userId],
  );

  const nowIso = new Date().toISOString();

  if (emailIdentity && emailIdentity.password_hash) {
    if (!input.currentPassword) {
      return {ok: false, status: 400, error: 'Enter your current password to confirm this change.'};
    }
    const matches = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
    if (!matches) {
      return {ok: false, status: 401, error: 'Current password is incorrect.'};
    }

    const nextHash = await hashPassword(input.newPassword);
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE auth_identities SET password_hash = $1, updated_at = $2 WHERE id = $3`,
        [nextHash, nowIso, emailIdentity.id],
      );
      if (input.currentSessionId) {
        await tx.execute(
          `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
          [nowIso, input.userId, input.currentSessionId],
        );
      }
    });
  } else {
    const email = (input.emailForOAuthOnlyAccount ?? '').trim();
    const emailLower = email.toLowerCase();
    if (!isValidEmail(emailLower)) {
      return {ok: false, status: 400, error: 'Provide a valid email address to enable email login.'};
    }
    const conflict = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE primary_email_lower = $1 AND id <> $2`,
      [emailLower, input.userId],
    );
    if (conflict) {
      return {ok: false, status: 409, error: 'That email address is already linked to another Maple Account.'};
    }
    const nextHash = await hashPassword(input.newPassword);
    const grantedRole = await resolveEmailGrantedRole(db, emailLower);
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE maple_users
         SET primary_email = $1,
             primary_email_lower = $2,
             email_verified = 0,
             role = CASE WHEN $3 IS NOT NULL AND role = 'player' THEN $3 ELSE role END,
             updated_at = $4
         WHERE id = $5`,
        [email, emailLower, grantedRole, nowIso, input.userId],
      );
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'email', $3, $4, $5, 0, $6, $7)`,
        [`auth_${crypto.randomUUID().replace(/-/g, '')}`, input.userId, emailLower, emailLower, nextHash, nowIso, nowIso],
      );
    });
  }

  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Account not found.'};
  }
  return {ok: true, account};
}

export async function updateHandle(
  db: MapleDatabase,
  userId: string,
  nextRawHandle: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const cleaned = normalizeHandle(nextRawHandle);
  if (!isValidHandle(cleaned)) {
    return {
      ok: false,
      status: 400,
      error: 'Handle must be 3–24 characters using letters, numbers, _, -, or .',
    };
  }

  const conflict = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE handle_lower = $1 AND id <> $2`,
    [cleaned.toLowerCase(), userId],
  );
  if (conflict) {
    return {ok: false, status: 409, error: 'That Maple handle is already in use.'};
  }

  await db.execute(`UPDATE maple_users SET handle = $1, handle_lower = $2, updated_at = $3 WHERE id = $4`, [
    cleaned,
    cleaned.toLowerCase(),
    new Date().toISOString(),
    userId,
  ]);

  const account = await getAccountViewByUserId(db, userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  return {ok: true, account};
}

export async function createOAuthStateRecord(
  db: MapleDatabase,
  secret: string,
  params: {
    provider: 'discord' | 'microsoft';
    mode: 'login' | 'link';
    userId: string | null;
    redirectUri: string;
    codeVerifier: string;
  },
): Promise<{state: string; bindingCookie: string}> {
  const state = generateRandomToken(32);
  const bindingCookie = generateRandomToken(32);
  const now = new Date();
  const expiresAtIso = new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString();

  await db.execute(
    `INSERT INTO oauth_states (state_hash, provider, mode, code_verifier_enc, user_id, session_binding_hash, redirect_uri, expires_at, consumed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9)`,
    [
      sha256Hex(state),
      params.provider,
      params.mode,
      encryptSensitiveText(params.codeVerifier, secret),
      params.userId,
      sha256Hex(bindingCookie),
      params.redirectUri,
      expiresAtIso,
      now.toISOString(),
    ],
  );

  return {state, bindingCookie};
}

export async function consumeOAuthStateRecord(
  db: MapleDatabase,
  secret: string,
  params: {
    provider: 'discord' | 'microsoft';
    state: string;
    bindingCookie: string | undefined;
    currentSessionUserId: string | null;
  },
): Promise<
  | {ok: true; mode: 'login' | 'link'; userId: string | null; codeVerifier: string; redirectUri: string}
  | {ok: false; error: string}
> {
  if (!params.state || !params.bindingCookie) {
    return {ok: false, error: 'Missing OAuth state or browser security cookie.'};
  }

  const stateHash = sha256Hex(params.state);
  const row = await db.queryOne<OAuthStateRow>(
    `SELECT state_hash, provider, mode, code_verifier_enc, user_id, session_binding_hash, redirect_uri, expires_at, consumed_at
     FROM oauth_states
     WHERE state_hash = $1`,
    [stateHash],
  );

  if (!row || row.provider !== params.provider || row.consumed_at) {
    return {ok: false, error: 'Invalid or already consumed OAuth state.'};
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {ok: false, error: 'OAuth authorization session expired. Please try again.'};
  }

  const expectedBind = Buffer.from(row.session_binding_hash, 'hex');
  const actualBind = Buffer.from(sha256Hex(params.bindingCookie), 'hex');
  if (expectedBind.length !== actualBind.length || !crypto.timingSafeEqual(expectedBind, actualBind)) {
    return {ok: false, error: 'OAuth browser session mismatch (CSRF check failed).'};
  }

  if (row.mode === 'link') {
    if (!row.user_id || !params.currentSessionUserId || row.user_id !== params.currentSessionUserId) {
      return {ok: false, error: 'Authenticated Maple Account session changed before OAuth completed.'};
    }
  }

  const codeVerifier = decryptSensitiveText(row.code_verifier_enc, secret);
  if (!codeVerifier) {
    return {ok: false, error: 'Unable to validate PKCE verifier.'};
  }

  const updated = await db.execute(
    `UPDATE oauth_states SET consumed_at = $1 WHERE state_hash = $2 AND consumed_at IS NULL`,
    [new Date().toISOString(), stateHash],
  );
  if (updated.rowCount !== 1) {
    return {ok: false, error: 'OAuth state already consumed.'};
  }

  return {
    ok: true,
    mode: row.mode,
    userId: row.user_id,
    codeVerifier,
    redirectUri: row.redirect_uri,
  };
}

async function generateUniqueHandleFromSeed(exec: SqlExecutor, seed: string): Promise<string> {
  const sanitized = seed.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 18);
  const base = sanitized.length >= 3 ? sanitized : 'MaplePlayer';
  const candidate = base;
  const firstConflict = await exec.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE handle_lower = $1`,
    [candidate.toLowerCase()],
  );
  if (!firstConflict) return candidate;

  for (let i = 0; i < 10; i++) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const next = `${base.slice(0, 19)}_${suffix}`;
    const conflict = await exec.queryOne<{id: string}>(
      `SELECT id FROM maple_users WHERE handle_lower = $1`,
      [next.toLowerCase()],
    );
    if (!conflict) return next;
  }
  return `player_${crypto.randomBytes(4).toString('hex')}`;
}

export async function linkOrSignInWithDiscord(
  db: MapleDatabase,
  params: {
    mode: 'login' | 'link';
    sessionUserId: string | null;
    discordUserId: string;
    username: string;
    globalName: string;
    avatarUrl: string | null;
    guildsJoinAuthorized?: boolean;
    guildJoinStatus?: DiscordGuildJoinStatus;
    guildJoinError?: string | null;
    guildMemberVerified?: boolean;
  },
): Promise<{ok: true; userId: string; account: AccountView} | {ok: false; status: number; error: string}> {
  const existingLink = await db.queryOne<DiscordLinkRow>(
    `SELECT id, user_id, discord_user_id FROM linked_discord_identities WHERE discord_user_id = $1`,
    [params.discordUserId],
  );

  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'discord' AND provider_subject = $1`,
    [params.discordUserId],
  );

  const existingOwnerId = existingLink?.user_id ?? existingAuth?.user_id ?? null;
  const nowIso = new Date().toISOString();

  if (params.mode !== 'link') {
    return {
      ok: false,
      status: 403,
      error: 'Direct Discord sign-in is disabled. Sign in to your Maple Account first, then link your Discord account.',
    };
  }

  if (!params.sessionUserId) {
    return {ok: false, status: 401, error: 'Sign in to your Maple Account before linking Discord.'};
  }
  if (existingOwnerId && existingOwnerId !== params.sessionUserId) {
    return {
      ok: false,
      status: 409,
      error: 'This Discord account is already linked to a different Maple Account.',
    };
  }

  const userDiscord = await db.queryOne<DiscordLinkRow>(
    `SELECT id, discord_user_id, guild_member_verified, guilds_join_authorized, guild_join_status
     FROM linked_discord_identities WHERE user_id = $1`,
    [params.sessionUserId],
  );
  if (userDiscord && userDiscord.discord_user_id !== params.discordUserId) {
    return {
      ok: false,
      status: 409,
      error: 'Your Maple Account already has a different Discord account linked. Unlink it first.',
    };
  }

  const guildsJoinAuthorized =
    params.guildsJoinAuthorized !== undefined
      ? params.guildsJoinAuthorized
        ? 1
        : 0
      : userDiscord
        ? toBool(userDiscord.guilds_join_authorized)
          ? 1
          : 0
        : 0;
  const guildMemberVerified =
    params.guildMemberVerified !== undefined
      ? params.guildMemberVerified
        ? 1
        : 0
      : userDiscord
        ? toBool(userDiscord.guild_member_verified)
          ? 1
          : 0
        : 0;
  const guildJoinStatus =
    params.guildJoinStatus ??
    (userDiscord
      ? normalizeGuildJoinStatus(userDiscord.guild_join_status, guildMemberVerified === 1)
      : 'authorization_required');
  const guildJoinError = params.guildJoinError !== undefined ? params.guildJoinError : null;

  await db.transaction(async (tx) => {
    if (userDiscord) {
      await tx.execute(
        `UPDATE linked_discord_identities
         SET username = $1,
             global_name = $2,
             avatar_url = $3,
             guild_member_verified = $4,
             guilds_join_authorized = $5,
             guild_join_status = $6,
             guild_join_error = $7,
             guild_join_updated_at = $8,
             updated_at = $9
         WHERE user_id = $10`,
        [
          params.username,
          params.globalName,
          params.avatarUrl,
          guildMemberVerified,
          guildsJoinAuthorized,
          guildJoinStatus,
          guildJoinError,
          nowIso,
          nowIso,
          params.sessionUserId,
        ],
      );
    } else {
      await tx.execute(
        `INSERT INTO linked_discord_identities (
           id, user_id, discord_user_id, username, global_name, avatar_url,
           guild_member_verified, guilds_join_authorized, guild_join_status,
           guild_join_error, guild_join_updated_at, linked_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          `dsc_${crypto.randomUUID().replace(/-/g, '')}`,
          params.sessionUserId,
          params.discordUserId,
          params.username,
          params.globalName,
          params.avatarUrl,
          guildMemberVerified,
          guildsJoinAuthorized,
          guildJoinStatus,
          guildJoinError,
          nowIso,
          nowIso,
          nowIso,
        ],
      );
    }
  });

  const account = await getAccountViewByUserId(db, params.sessionUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, userId: params.sessionUserId, account};
}

export async function updateDiscordGuildJoinOutcome(
  db: MapleDatabase,
  params: {
    userId: string;
    guildsJoinAuthorized: boolean;
    guildMemberVerified: boolean;
    guildJoinStatus: DiscordGuildJoinStatus;
    guildJoinError: string | null;
  },
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE linked_discord_identities
     SET guild_member_verified = $1,
         guilds_join_authorized = $2,
         guild_join_status = $3,
         guild_join_error = $4,
         guild_join_updated_at = $5,
         updated_at = $6
     WHERE user_id = $7`,
    [
      params.guildMemberVerified ? 1 : 0,
      params.guildsJoinAuthorized ? 1 : 0,
      params.guildJoinStatus,
      params.guildJoinError,
      nowIso,
      nowIso,
      params.userId,
    ],
  );
}

export async function linkOrSignInWithMicrosoftAndMinecraft(
  db: MapleDatabase,
  params: {
    mode: 'login' | 'link';
    sessionUserId: string | null;
    microsoftSubject: string;
    minecraftUuid: string;
    username: string;
    skinUrl: string;
    skinVariant: 'classic' | 'slim';
  },
): Promise<
  | {ok: true; userId: string; account: AccountView; createdAccount: boolean}
  | {ok: false; status: number; error: string}
> {
  const existingByUuid = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id, minecraft_uuid, microsoft_subject FROM linked_minecraft_identities WHERE minecraft_uuid = $1`,
    [params.minecraftUuid],
  );
  const existingByMsSubject = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id, minecraft_uuid, microsoft_subject FROM linked_minecraft_identities WHERE microsoft_subject = $1`,
    [params.microsoftSubject],
  );
  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
    [params.microsoftSubject],
  );

  const existingOwnerId =
    existingByUuid?.user_id ?? existingByMsSubject?.user_id ?? existingAuth?.user_id ?? null;
  const nowIso = new Date().toISOString();

  if (params.mode === 'link') {
    if (!params.sessionUserId) {
      return {
        ok: false,
        status: 401,
        error: 'Sign in to your Maple Account before connecting Minecraft.',
      };
    }
    if (existingOwnerId && existingOwnerId !== params.sessionUserId) {
      return {
        ok: false,
        status: 409,
        error: 'This Microsoft / Minecraft Java account is already linked to another Maple Account.',
      };
    }

    const userMinecraft = await db.queryOne<MinecraftLinkRow>(
      `SELECT id, minecraft_uuid FROM linked_minecraft_identities WHERE user_id = $1`,
      [params.sessionUserId],
    );
    if (userMinecraft && userMinecraft.minecraft_uuid !== params.minecraftUuid) {
      return {
        ok: false,
        status: 409,
        error: 'Your Maple Account already has another Minecraft Java profile linked. Unlink it first.',
      };
    }

    await db.transaction(async (tx) => {
      if (userMinecraft) {
        await tx.execute(
          `UPDATE linked_minecraft_identities
           SET microsoft_subject = $1, current_username = $2, skin_url = $3, skin_variant = $4, ownership_verified = 1, updated_at = $5
           WHERE user_id = $6`,
          [
            params.microsoftSubject,
            params.username,
            params.skinUrl,
            params.skinVariant,
            nowIso,
            params.sessionUserId,
          ],
        );
      } else {
        await tx.execute(
          `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
          [
            `mc_${crypto.randomUUID().replace(/-/g, '')}`,
            params.sessionUserId,
            params.microsoftSubject,
            params.minecraftUuid,
            params.username,
            params.skinUrl,
            params.skinVariant,
            nowIso,
            nowIso,
          ],
        );
      }

      const userHasMsAuth = await tx.queryOne<{id: string}>(
        `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
        [params.sessionUserId],
      );
      if (existingAuth) {
        await tx.execute(
          `UPDATE auth_identities SET provider_label = $1, updated_at = $2 WHERE id = $3`,
          [params.username, nowIso, existingAuth.id],
        );
      } else if (userHasMsAuth) {
        await tx.execute(
          `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
          [params.microsoftSubject, params.username, nowIso, userHasMsAuth.id],
        );
      } else {
        await tx.execute(
          `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
           VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
          [
            `auth_${crypto.randomUUID().replace(/-/g, '')}`,
            params.sessionUserId,
            params.microsoftSubject,
            params.username,
            nowIso,
            nowIso,
          ],
        );
      }
    });

    const account = await getAccountViewByUserId(db, params.sessionUserId);
    if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
    return {ok: true, userId: params.sessionUserId, account, createdAccount: false};
  }

  // mode === 'login': resolve any Maple Account already linked with this Minecraft or Microsoft account; never auto-merge solely by email
  let targetUserId = existingOwnerId;
  const createdAccount = !targetUserId;

  await db.transaction(async (tx) => {
    if (!targetUserId) {
      targetUserId = generateUserId();
      const handle = await generateUniqueHandleFromSeed(tx, params.username);
      await tx.execute(
        `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, shards_balance, pending_shards_balance, created_at, updated_at)
         VALUES ($1, $2, $3, NULL, NULL, 0, 0, 0, $4, $5)`,
        [targetUserId, handle, handle.toLowerCase(), nowIso, nowIso],
      );
    }

    const authBySubject = await tx.queryOne<{id: string; user_id: string}>(
      `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
      [params.microsoftSubject],
    );
    const authByUser = await tx.queryOne<{id: string; provider_subject: string}>(
      `SELECT id, provider_subject FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
      [targetUserId],
    );

    if (authBySubject) {
      if (authBySubject.user_id === targetUserId) {
        await tx.execute(
          `UPDATE auth_identities SET provider_label = $1, verified = 1, updated_at = $2 WHERE id = $3`,
          [params.username, nowIso, authBySubject.id],
        );
      } else {
        // An empty Microsoft-only stub row existed under this subject while Minecraft UUID resolved to targetUserId.
        const stubHasLinks = await tx.queryOne<{cnt: number | string}>(
          `SELECT (
             (SELECT COUNT(*) FROM auth_identities WHERE user_id = $1 AND provider != 'microsoft') +
             (SELECT COUNT(*) FROM linked_minecraft_identities WHERE user_id = $1) +
             (SELECT COUNT(*) FROM linked_discord_identities WHERE user_id = $1) +
             (SELECT COUNT(*) FROM payment_records WHERE user_id = $1)
           ) AS cnt`,
          [authBySubject.user_id],
        );
        if (!authByUser && Number(stubHasLinks?.cnt ?? 0) === 0) {
          await tx.execute(
            `UPDATE auth_identities SET user_id = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
            [targetUserId, params.username, nowIso, authBySubject.id],
          );
        }
      }
    } else if (authByUser) {
      await tx.execute(
        `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, verified = 1, updated_at = $3 WHERE id = $4`,
        [params.microsoftSubject, params.username, nowIso, authByUser.id],
      );
    } else {
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
        [
          `auth_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          params.username,
          nowIso,
          nowIso,
        ],
      );
    }

    const linkRow = await tx.queryOne<{
      id: string;
      microsoft_subject: string;
      minecraft_uuid: string;
    }>(
      `SELECT id, microsoft_subject, minecraft_uuid FROM linked_minecraft_identities WHERE user_id = $1`,
      [targetUserId],
    );
    if (!linkRow) {
      await tx.execute(
        `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
        [
          `mc_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          params.minecraftUuid,
          params.username,
          params.skinUrl,
          params.skinVariant,
          nowIso,
          nowIso,
        ],
      );
    } else {
      const canSyncSubject =
        !existingByMsSubject || existingByMsSubject.user_id === targetUserId;
      await tx.execute(
        `UPDATE linked_minecraft_identities
         SET microsoft_subject = $1, current_username = $2, skin_url = $3, skin_variant = $4, ownership_verified = 1, updated_at = $5
         WHERE user_id = $6`,
        [
          canSyncSubject ? params.microsoftSubject : linkRow.microsoft_subject,
          params.username,
          params.skinUrl,
          params.skinVariant,
          nowIso,
          targetUserId,
        ],
      );
    }
  });

  if (!targetUserId) {
    return {ok: false, status: 500, error: 'Could not resolve Microsoft login account.'};
  }
  const account = await getAccountViewByUserId(db, targetUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, userId: targetUserId, account, createdAccount};
}

export async function signInWithMicrosoftIdentityOnly(
  db: MapleDatabase,
  params: {
    microsoftSubject: string;
    microsoftLabel: string;
  },
): Promise<{ok: true; userId: string; account: AccountView} | {ok: false; status: number; error: string}> {
  const existingAuth = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
    [params.microsoftSubject],
  );
  const existingMc = await db.queryOne<MinecraftLinkRow>(
    `SELECT id, user_id FROM linked_minecraft_identities WHERE microsoft_subject = $1`,
    [params.microsoftSubject],
  );

  let targetUserId = existingAuth?.user_id ?? existingMc?.user_id ?? null;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (!targetUserId) {
      targetUserId = generateUserId();
      const seed = params.microsoftLabel.split('@')[0] || 'MaplePlayer';
      const handle = await generateUniqueHandleFromSeed(tx, seed);
      await tx.execute(
        `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, shards_balance, pending_shards_balance, created_at, updated_at)
         VALUES ($1, $2, $3, NULL, NULL, 0, 0, 0, $4, $5)`,
        [targetUserId, handle, handle.toLowerCase(), nowIso, nowIso],
      );
    }

    const authBySubject = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE provider = 'microsoft' AND provider_subject = $1`,
      [params.microsoftSubject],
    );
    const authByUser = await tx.queryOne<{id: string}>(
      `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`,
      [targetUserId],
    );
    if (!authBySubject && !authByUser) {
      await tx.execute(
        `INSERT INTO auth_identities (id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at)
         VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $6)`,
        [
          `auth_${crypto.randomUUID().replace(/-/g, '')}`,
          targetUserId,
          params.microsoftSubject,
          params.microsoftLabel,
          nowIso,
          nowIso,
        ],
      );
    } else if (authByUser && !authBySubject) {
      await tx.execute(
        `UPDATE auth_identities SET provider_subject = $1, provider_label = $2, updated_at = $3 WHERE id = $4`,
        [params.microsoftSubject, params.microsoftLabel, nowIso, authByUser.id],
      );
    }
  });

  if (!targetUserId) {
    return {ok: false, status: 500, error: 'Could not resolve Microsoft login account.'};
  }
  const account = await getAccountViewByUserId(db, targetUserId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, userId: targetUserId, account};
}

export async function unlinkDiscordIdentity(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const authCountRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM auth_identities WHERE user_id = $1`,
    [userId],
  );
  const discordAuth = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'discord'`,
    [userId],
  );
  const totalAuths = Number(authCountRow?.cnt ?? 0);
  if (discordAuth && totalAuths <= 1) {
    return {
      ok: false,
      status: 400,
      error: 'Add an email password or Microsoft sign-in before unlinking Discord so you do not lose access to your Maple Account.',
    };
  }

  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM linked_discord_identities WHERE user_id = $1`, [userId]);
    await tx.execute(`DELETE FROM auth_identities WHERE user_id = $1 AND provider = 'discord'`, [
      userId,
    ]);
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, account};
}

export async function unlinkMinecraftIdentity(
  db: MapleDatabase,
  userId: string,
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const emailAuth = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'email'`,
    [userId],
  );
  if (!emailAuth) {
    return {
      ok: false,
      status: 400,
      error: 'Add an email and password before disconnecting Microsoft so you do not lose access to your Maple Account.',
    };
  }

  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM linked_minecraft_identities WHERE user_id = $1`, [userId]);
    await tx.execute(`DELETE FROM auth_identities WHERE user_id = $1 AND provider = 'microsoft'`, [
      userId,
    ]);
  });

  const account = await getAccountViewByUserId(db, userId);
  if (!account) return {ok: false, status: 404, error: 'Maple Account not found.'};
  return {ok: true, account};
}

export async function revokeMinecraftVerification(
  db: MapleDatabase,
  params: {userId?: string | null; microsoftSubject?: string | null},
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let updated = false;
  if (params.userId) {
    const res = await db.execute(
      `UPDATE linked_minecraft_identities
       SET ownership_verified = 0, updated_at = $1
       WHERE user_id = $2 AND ownership_verified = 1`,
      [nowIso, params.userId],
    );
    if (res.rowCount > 0) updated = true;
  }
  if (params.microsoftSubject) {
    const res = await db.execute(
      `UPDATE linked_minecraft_identities
       SET ownership_verified = 0, updated_at = $1
       WHERE microsoft_subject = $2 AND ownership_verified = 1`,
      [nowIso, params.microsoftSubject],
    );
    if (res.rowCount > 0) updated = true;
  }
  return updated;
}

export async function cleanupUserReferencesBeforeDelete(
  tx: SqlExecutor,
  params: {userId: string; primaryEmailLower: string | null},
): Promise<void> {
  const {userId, primaryEmailLower} = params;
  const voterKey = `u_${userId}`;

  const votedArticles = await tx.queryAll<{article_id: string}>(
    `SELECT DISTINCT article_id FROM support_kb_votes WHERE voter_key = $1`,
    [voterKey],
  );
  if (votedArticles.length > 0) {
    await tx.execute(`DELETE FROM support_kb_votes WHERE voter_key = $1`, [voterKey]);
    for (const row of votedArticles) {
      await tx.execute(
        `UPDATE support_kb_articles
         SET helpful_yes = (
               SELECT COUNT(*) FROM support_kb_votes v
               WHERE v.article_id = support_kb_articles.id AND v.vote = 'yes'
             ),
             helpful_no = (
               SELECT COUNT(*) FROM support_kb_votes v
               WHERE v.article_id = support_kb_articles.id AND v.vote = 'no'
             )
         WHERE id = $1`,
        [row.article_id],
      );
    }
  }

  await tx.execute(`UPDATE support_tickets SET assigned_staff_id = NULL WHERE assigned_staff_id = $1`, [
    userId,
  ]);
  await tx.execute(`UPDATE support_tickets SET assigned_agent_id = NULL WHERE assigned_agent_id = $1`, [
    userId,
  ]);
  await tx.execute(`UPDATE support_csat_feedback SET agent_user_id = NULL WHERE agent_user_id = $1`, [
    userId,
  ]);
  await tx.execute(
    `UPDATE support_customer_notes SET author_user_id = NULL WHERE author_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE payment_records SET reviewed_by_user_id = NULL WHERE reviewed_by_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE support_kb_articles SET author_user_id = NULL WHERE author_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE support_automation_rules SET created_by_user_id = NULL WHERE created_by_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE support_canned_messages SET created_by_user_id = NULL WHERE created_by_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE support_email_templates SET updated_by_user_id = NULL WHERE updated_by_user_id = $1`,
    [userId],
  );
  await tx.execute(
    `UPDATE support_settings SET updated_by_user_id = NULL WHERE updated_by_user_id = $1`,
    [userId],
  );

  if (primaryEmailLower) {
    await tx.execute(`DELETE FROM panel_access_emails WHERE email_lower = $1`, [primaryEmailLower]);
  }
}

export async function changeAccountEmail(
  db: MapleDatabase,
  input: {
    userId: string;
    newEmail: string;
    currentPassword?: string;
    currentSessionId?: string;
  },
): Promise<
  | {
      ok: true;
      account: AccountView;
      verificationToken: string;
      newEmail: string;
      previousEmail: string | null;
    }
  | {ok: false; status: number; error: string}
> {
  const newEmail = input.newEmail.trim();
  const newEmailLower = newEmail.toLowerCase();

  if (!isValidEmail(newEmailLower)) {
    return {ok: false, status: 400, error: 'Please enter a valid email address.'};
  }

  const user = await db.queryOne<UserRow>(
    `SELECT id, handle, primary_email, primary_email_lower, email_verified, role
     FROM maple_users
     WHERE id = $1`,
    [input.userId],
  );
  if (!user) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }

  if (user.primary_email_lower === newEmailLower) {
    return {ok: false, status: 400, error: 'That is already your current account email address.'};
  }

  const emailIdentity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE user_id = $1 AND provider = 'email'`,
    [input.userId],
  );

  if (emailIdentity && emailIdentity.password_hash) {
    if (!input.currentPassword) {
      return {
        ok: false,
        status: 400,
        error: 'Enter your current password to confirm changing your email address.',
      };
    }
    const valid = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
    if (!valid) {
      return {ok: false, status: 401, error: 'Current password is incorrect.'};
    }
  }

  const conflictingUser = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_users WHERE primary_email_lower = $1 AND id <> $2`,
    [newEmailLower, input.userId],
  );
  const conflictingIdentity = await db.queryOne<{id: string}>(
    `SELECT id FROM auth_identities WHERE provider = 'email' AND provider_subject = $1 AND user_id <> $2`,
    [newEmailLower, input.userId],
  );
  if (conflictingUser || conflictingIdentity) {
    return {
      ok: false,
      status: 409,
      error: 'That email address is already linked to another Maple Account.',
    };
  }

  const verificationToken = generateRandomToken(32);
  const verificationHash = sha256Hex(verificationToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const verifyExpiresIso = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS).toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_users
       SET primary_email = $1,
           primary_email_lower = $2,
           email_verified = 0,
           updated_at = $3
       WHERE id = $4`,
      [newEmail, newEmailLower, nowIso, input.userId],
    );

    if (emailIdentity) {
      await tx.execute(
        `UPDATE auth_identities
         SET provider_subject = $1,
             provider_label = $2,
             verified = 0,
             updated_at = $3
         WHERE id = $4`,
        [newEmailLower, newEmailLower, nowIso, emailIdentity.id],
      );
    }

    await tx.execute(
      `UPDATE email_verifications
       SET consumed_at = $1
       WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, input.userId],
    );

    await tx.execute(
      `INSERT INTO email_verifications (id, user_id, email_lower, token_hash, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6)`,
      [
        `ver_${crypto.randomUUID().replace(/-/g, '')}`,
        input.userId,
        newEmailLower,
        verificationHash,
        verifyExpiresIso,
        nowIso,
      ],
    );

    if (input.currentSessionId) {
      await tx.execute(
        `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND id <> $3 AND revoked_at IS NULL`,
        [nowIso, input.userId, input.currentSessionId],
      );
    }
  });

  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }

  return {
    ok: true,
    account,
    verificationToken,
    newEmail,
    previousEmail: user.primary_email,
  };
}

export async function deleteOwnAccount(
  db: MapleDatabase,
  input: {
    userId: string;
    currentPassword?: string;
    confirmText: string;
  },
): Promise<
  | {ok: true; deletedUserId: string; deletedHandle: string; discordUserId: string | null}
  | {ok: false; status: number; error: string}
> {
  if (input.confirmText.trim() !== 'DELETE') {
    return {
      ok: false,
      status: 400,
      error: 'Type DELETE to confirm permanent account deletion.',
    };
  }

  const emailIdentity = await db.queryOne<AuthIdentityRow>(
    `SELECT id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at
     FROM auth_identities
     WHERE user_id = $1 AND provider = 'email'`,
    [input.userId],
  );

  if (emailIdentity && emailIdentity.password_hash) {
    if (!input.currentPassword) {
      return {
        ok: false,
        status: 400,
        error: 'Enter your current password to confirm deleting your account.',
      };
    }
    const valid = await verifyPassword(input.currentPassword, emailIdentity.password_hash);
    if (!valid) {
      return {ok: false, status: 401, error: 'Current password is incorrect.'};
    }
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return db.transaction(async (tx) => {
    const user = await tx.queryOne<{
      id: string;
      handle: string;
      primary_email_lower: string | null;
      role: string;
    }>(
      `SELECT id, handle, primary_email_lower, role
       FROM maple_users
       WHERE id = $1${lockClause}`,
      [input.userId],
    );
    if (!user) {
      return {ok: false as const, status: 404, error: 'Maple Account not found.'};
    }

    if (normalizeRole(user.role) === 'admin') {
      const otherAdminRow = await tx.queryOne<{cnt: number | string}>(
        `SELECT COUNT(*) AS cnt FROM maple_users WHERE role = 'admin' AND id <> $1`,
        [user.id],
      );
      if (Number(otherAdminRow?.cnt ?? 0) === 0) {
        return {
          ok: false as const,
          status: 400,
          error:
            'You are the last administrator account. Assign another admin before deleting your account.',
        };
      }
    }

    const discordRow = await tx.queryOne<{discord_user_id: string}>(
      `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
      [user.id],
    );

    await cleanupUserReferencesBeforeDelete(tx, {
      userId: user.id,
      primaryEmailLower: user.primary_email_lower,
    });

    await tx.execute(`DELETE FROM maple_users WHERE id = $1`, [user.id]);

    return {
      ok: true as const,
      deletedUserId: user.id,
      deletedHandle: user.handle,
      discordUserId: discordRow?.discord_user_id ?? null,
    };
  });
}


