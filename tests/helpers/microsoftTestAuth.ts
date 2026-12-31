import crypto from 'node:crypto';
import type {MapleDatabase} from '../../server/db/client.ts';
import {createSession} from '../../server/services/accountRepo.ts';
import {
  MSA_CONSUMERS_TENANT_ID,
  type MicrosoftJwksDocument,
} from '../../server/services/minecraftOAuth.ts';
import {SESSION_COOKIE_NAME} from '../../server/utils/cookies.ts';

export type TestStaffRole = 'player' | 'moderator' | 'staff' | 'admin';

export interface VerifiedMicrosoftUserOptions {
  handle: string;
  email?: string | null;
  emailVerified?: boolean;
  minecraftUuid?: string;
  minecraftUsername?: string;
  microsoftSubject?: string;
  role?: TestStaffRole;
  discordUserId?: string;
  discordUsername?: string;
  mapleAccountCompleted?: boolean;
  shardsBalance?: number;
  userId?: string;
  shortId?: string;
  createSession?: boolean;
  userAgent?: string;
  ipAddress?: string;
}

export interface VerifiedMicrosoftUserResult {
  userId: string;
  shortId: string;
  handle: string;
  email: string | null;
  minecraftUuid: string;
  minecraftUsername: string;
  microsoftSubject: string;
  role: TestStaffRole;
  sessionToken: string | null;
  cookieHeader: string | null;
}

function randomHex(bytes: number): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function deterministicUuidHex(seed: string): string {
  return crypto.createHash('sha256').update(`maple-test-uuid:${seed}`).digest('hex').slice(0, 32);
}

export async function createVerifiedMicrosoftUser(
  db: MapleDatabase,
  opts: VerifiedMicrosoftUserOptions,
): Promise<VerifiedMicrosoftUserResult> {
  const nowIso = new Date().toISOString();
  const suffix = randomHex(6);
  const handle = opts.handle;
  const handleLower = handle.toLowerCase();
  const userId = opts.userId ?? `usr_ms_${handleLower.replace(/[^a-z0-9]/g, '').slice(0, 12)}_${suffix}`;
  const shortId = opts.shortId ?? `MP-${randomHex(3).toUpperCase()}`;
  const email = opts.email === undefined ? null : opts.email;
  const emailLower = email ? email.trim().toLowerCase() : null;
  const emailVerified = email && opts.emailVerified !== false ? 1 : 0;
  const role: TestStaffRole = opts.role ?? 'player';
  const mapleAccountCompleted = opts.mapleAccountCompleted === false ? 0 : 1;
  const minecraftUuid = (opts.minecraftUuid ?? randomHex(16)).toLowerCase().replace(/-/g, '');
  const minecraftUsername =
    (opts.minecraftUsername ?? handle.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16)) || `Player_${suffix.slice(0, 6)}`;
  const microsoftSubject = opts.microsoftSubject ?? `oid-${randomHex(8)}-${randomHex(4)}`;
  const shardsBalance = opts.shardsBalance ?? 0;

  await db.execute(
    `INSERT INTO maple_users (
       id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower,
       email_verified, maple_account_completed, role, account_status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10, $10)`,
    [
      userId,
      shortId,
      handle,
      handleLower,
      email,
      emailLower,
      emailVerified,
      mapleAccountCompleted,
      role,
      nowIso,
    ],
  );

  await db.execute(
    `INSERT INTO auth_identities (
       id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at
     ) VALUES ($1, $2, 'microsoft', $3, $4, NULL, 1, $5, $5)`,
    [`aid_ms_${suffix}`, userId, microsoftSubject, email ?? minecraftUsername, nowIso],
  );

  await db.execute(
    `INSERT INTO minecraft_entitlements (
       minecraft_uuid, current_username, shards_balance, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $4)
     ON CONFLICT (minecraft_uuid) DO NOTHING`,
    [minecraftUuid, minecraftUsername, shardsBalance, nowIso],
  );

  await db.execute(
    `INSERT INTO linked_minecraft_identities (
       id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant,
       ownership_verified, verified_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'classic', 1, $7, $7)`,
    [
      `lmi_${suffix}`,
      userId,
      microsoftSubject,
      minecraftUuid,
      minecraftUsername,
      `https://mc-heads.net/avatar/${minecraftUuid}/96`,
      nowIso,
    ],
  );

  if (role !== 'player') {
    const roleRow = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_identity_roles WHERE staff_panel_role = $1 LIMIT 1`,
      [role],
    );
    if (!roleRow) {
      throw new Error(`No seeded maple_identity_roles row found for staff_panel_role='${role}'`);
    }
    await db.execute(
      `INSERT INTO minecraft_primary_roles (
         minecraft_uuid, user_id, role_id, assigned_by_handle, reason, assigned_at, updated_at
       ) VALUES ($1, $2, $3, 'test-fixture', 'Verified Microsoft UUID staff fixture', $4, $4)
       ON CONFLICT (minecraft_uuid) DO UPDATE SET role_id = EXCLUDED.role_id, user_id = EXCLUDED.user_id, updated_at = EXCLUDED.updated_at`,
      [minecraftUuid, userId, roleRow.id, nowIso],
    );
  }

  if (opts.discordUserId) {
    const discordUsername = opts.discordUsername ?? `${handleLower}_dc`;
    await db.execute(
      `INSERT INTO linked_discord_identities (
         id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at
       ) VALUES ($1, $2, $3, $4, $4, NULL, $5, $5)`,
      [`ldi_${suffix}`, userId, opts.discordUserId, discordUsername, nowIso],
    );
    await db.execute(
      `INSERT INTO auth_identities (
         id, user_id, provider, provider_subject, provider_label, password_hash, verified, created_at, updated_at
       ) VALUES ($1, $2, 'discord', $3, $4, NULL, 1, $5, $5)
       ON CONFLICT (user_id, provider) DO NOTHING`,
      [`aid_dc_${suffix}`, userId, opts.discordUserId, discordUsername, nowIso],
    );
  }

  let sessionToken: string | null = null;
  let cookieHeader: string | null = null;
  if (opts.createSession !== false) {
    const sess = await createSession(db, userId, {
      userAgent: opts.userAgent ?? 'MapleTestSuite/1.0',
      ipAddress: opts.ipAddress ?? '127.0.0.1',
    });
    sessionToken = sess.token;
    cookieHeader = `${SESSION_COOKIE_NAME}=${sess.token}`;
  }

  return {
    userId,
    shortId,
    handle,
    email,
    minecraftUuid,
    minecraftUsername,
    microsoftSubject,
    role,
    sessionToken,
    cookieHeader,
  };
}

export interface RsaOidcTestHelper {
  kid: string;
  jwks: MicrosoftJwksDocument;
  signIdToken: (
    claims: {
      aud: string;
      nonce?: string;
      oid?: string;
      sub?: string;
      tid?: string;
      iss?: string;
      email?: string;
      preferred_username?: string;
      iat?: number;
      nbf?: number;
      exp?: number;
      [key: string]: unknown;
    },
    headerOverrides?: Record<string, unknown>,
  ) => string;
  buildDiscoveryResponse: (overrides?: {issuer?: string; jwks_uri?: string}) => Record<string, unknown>;
}

export function createRsaOidcTestHelper(kid = 'test-ms-kid-1'): RsaOidcTestHelper {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const pubJwk = publicKey.export({format: 'jwk'}) as Record<string, unknown>;
  const jwks: MicrosoftJwksDocument = {
    keys: [
      {
        kty: 'RSA',
        use: 'sig',
        alg: 'RS256',
        kid,
        n: String(pubJwk.n),
        e: String(pubJwk.e),
      },
    ],
  };

  const signIdToken: RsaOidcTestHelper['signIdToken'] = (claims, headerOverrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const tid = claims.tid ?? MSA_CONSUMERS_TENANT_ID;
    const payload = {
      iss: claims.iss ?? `https://login.microsoftonline.com/${tid}/v2.0`,
      tid,
      iat: now - 5,
      nbf: now - 5,
      exp: now + 600,
      oid: claims.oid ?? `oid-${randomHex(8)}`,
      sub: claims.sub ?? `sub-${randomHex(8)}`,
      ...claims,
    };
    const header = {alg: 'RS256', typ: 'JWT', kid, ...headerOverrides};
    const h = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
    const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    if (header.alg === 'none') {
      return `${h}.${p}.unsigned`;
    }
    const sig = crypto
      .createSign('RSA-SHA256')
      .update(`${h}.${p}`, 'ascii')
      .sign(privateKey)
      .toString('base64url');
    return `${h}.${p}.${sig}`;
  };

  const buildDiscoveryResponse = (overrides: {issuer?: string; jwks_uri?: string} = {}) => ({
    issuer: overrides.issuer ?? `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/v2.0`,
    jwks_uri: overrides.jwks_uri ?? `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/discovery/v2.0/keys`,
  });

  return {kid, jwks, signIdToken, buildDiscoveryResponse};
}
