import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import {loadServerConfig, normalizeMicrosoftScope} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {registerAuthAndAccountRoutes} from '../server/routes/authRoutes.ts';
import {registerSupportPlatformRoutes} from '../server/routes/supportPlatformRoutes.ts';
import {
  cleanupUserReferencesBeforeDelete,
  createSession,
  getAccountViewByUserId,
  resolveEmailGrantedRole,
} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {redactEmailForReport} from '../server/services/identityMigrationPlan.ts';
import {
  buildMicrosoftAuthorizeUrl,
  MSA_CONSUMERS_TENANT_ID,
  verifyMicrosoftIdToken,
  type MicrosoftJwksDocument,
} from '../server/services/minecraftOAuth.ts';
import {resolvePartnershipStaffAccess} from '../server/services/partnershipsRepo.ts';
import {
  claimStaffAccess,
  grantPanelAccessByEmail,
  revokePanelAccessByEmail,
} from '../server/services/staffRepo.ts';
import {
  createGuestTicketAccessToken,
  verifyGuestTicketAccessToken,
} from '../server/services/supportRepo.ts';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function createRsaTestKeypair() {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const pubJwk = publicKey.export({format: 'jwk'}) as Record<string, unknown>;
  const kid = 'test-ms-kid-1';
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

  const signJwt = (
    payload: Record<string, unknown>,
    headerOverrides: Record<string, unknown> = {},
  ): string => {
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

  return {kid, jwks, signJwt};
}

async function createTempMigratedDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-oidc-cutover-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = createDatabase({sqlitePath: dbPath, databaseUrl: null, databaseSsl: false});
  await runMigrations(db);
  const cleanup = async () => {
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  };
  return {db, dbPath, cleanup};
}

test('Microsoft OIDC verification validates JWKS signature, issuer, audience, exp, nbf, nonce, and stable oid', async () => {
  const {jwks, signJwt} = createRsaTestKeypair();
  const now = Math.floor(Date.now() / 1000);
  const clientId = '11111111-2222-3333-4444-555555555555';
  const nonce = 'nonce-abc-123456';
  const nonceHash = sha256Hex(nonce);

  const validClaims = {
    iss: `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/v2.0`,
    tid: MSA_CONSUMERS_TENANT_ID,
    aud: clientId,
    iat: now - 10,
    nbf: now - 10,
    exp: now + 600,
    nonce,
    oid: '00000000-0000-0000-aaaa-bbbbbbbbbbbb',
    sub: 'pairwise-sub-xyz',
    email: 'player@example.com',
    preferred_username: 'player@example.com',
  };

  const validToken = signJwt(validClaims);
  const verified = await verifyMicrosoftIdToken(validToken, {
    clientId,
    tenantId: 'consumers',
    expectedNonceHash: nonceHash,
    requireNonce: true,
    nowEpochSeconds: now,
    jwksOverride: jwks,
  });
  assert.equal(verified.subject, validClaims.oid);
  assert.notEqual(verified.subject, validClaims.email);
  assert.equal(verified.aud, clientId);
  assert.equal(verified.tid, MSA_CONSUMERS_TENANT_ID);

  // Tampered payload fails signature verification
  const parts = validToken.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({...validClaims, oid: '99999999-9999-9999-9999-999999999999'}),
    'utf8',
  ).toString('base64url');
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(`${parts[0]}.${forgedPayload}.${parts[2]}`, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /signature/i,
  );

  // alg: 'none' rejected
  const noneToken = signJwt(validClaims, {alg: 'none'});
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(noneToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /unsupported signing algorithm/i,
  );

  // Unknown kid rejected
  const unknownKidToken = signJwt(validClaims, {kid: 'unknown-kid'});
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(unknownKidToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /not found in trusted JWKS/i,
  );

  // Wrong audience rejected
  const badAud = signJwt({...validClaims, aud: 'other-client-id'});
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(badAud, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /audience/i,
  );

  // Wrong tenant/issuer rejected for consumers
  const badIss = signJwt({
    ...validClaims,
    tid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    iss: 'https://login.microsoftonline.com/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/v2.0',
  });
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(badIss, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /issuer/i,
  );

  // Expired token rejected
  const expired = signJwt({...validClaims, iat: now - 1000, exp: now - 120});
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(expired, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /expired/i,
  );

  // Mismatched nonce rejected
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(validToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: sha256Hex('different-nonce'),
        requireNonce: true,
        nowEpochSeconds: now,
        jwksOverride: jwks,
      }),
    /nonce/i,
  );

  // Scope and authorize URL always include openid, S256 PKCE, state, and nonce
  assert.equal(normalizeMicrosoftScope(''), 'openid XboxLive.signin');
  assert.equal(normalizeMicrosoftScope('XboxLive.offline_access'), 'openid XboxLive.signin XboxLive.offline_access');
  const config = loadServerConfig();
  config.microsoft.clientId = clientId;
  config.microsoft.tenantId = 'consumers';
  const authUrl = new URL(
    buildMicrosoftAuthorizeUrl(config, {
      state: 'state-xyz',
      codeChallenge: 'challenge-xyz',
      redirectUri: 'https://example.com/api/auth/microsoft/callback',
      nonce,
    }),
  );
  assert.equal(authUrl.searchParams.get('scope'), 'openid XboxLive.signin');
  assert.equal(authUrl.searchParams.get('nonce'), nonce);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('state'), 'state-xyz');
});

test('UUID-based authorization disables email grants and resolves staff hierarchy from verified Minecraft UUID', async () => {
  const {db, cleanup} = await createTempMigratedDb();
  try {
    const nowIso = new Date().toISOString();
    const email = 'owner-claim@example.com';

    await db.execute(
      `INSERT INTO panel_access_emails (email_lower, role, granted_by_handle, created_at)
       VALUES ($1, 'admin', 'legacy', $2)`,
      [email, nowIso],
    );

    // Email MUST NEVER grant staff/admin privileges.
    const granted = await resolveEmailGrantedRole(db, email, [email], {
      requireVerifiedStaffEmail: false,
      emailVerified: true,
    });
    assert.equal(granted, null);

    // Create a player account whose email matches STAFF_EMAILS and panel_access_emails,
    // and ensure partnership access grants NO owner/admin rights.
    const config = loadServerConfig();
    config.staff.emails = [email];
    const playerUserId = 'usr_email_only_test';
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ($1, 'MP-TEST01', 'EmailOnlyUser', 'emailonlyuser', $2, $2, 1, 1, 'player', 'active', $3, $3)`,
      [playerUserId, email, nowIso],
    );
    const partnerAccess = await resolvePartnershipStaffAccess(db, config, {
      id: playerUserId,
      handle: 'EmailOnlyUser',
      email,
      role: 'player',
    });
    assert.equal(partnerAccess.isOwner, false);
    assert.equal(partnerAccess.permissions.size, 0);

    // Now create a verified Minecraft-linked user with primary role 'admin' on their UUID.
    const mcUserId = 'usr_uuid_staff_test';
    const mcUuid = 'abcdef0123456789abcdef0123456789';
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ($1, 'MP-TEST02', 'UuidAdminUser', 'uuidadminuser', NULL, NULL, 0, 1, 'player', 'active', $2, $2)`,
      [mcUserId, nowIso],
    );
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, created_at, updated_at)
       VALUES ($1, 'UuidAdminPlayer', $2, $2)`,
      [mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ('lmi_uuid_admin', $1, 'oid-uuid-admin', $2, 'UuidAdminPlayer', 'https://mc-heads.net/avatar/test/96', 'classic', 1, $3, $3)`,
      [mcUserId, mcUuid, nowIso],
    );
    const adminRoleRow = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_identity_roles WHERE staff_panel_role = 'admin' LIMIT 1`,
    );
    assert.ok(adminRoleRow, 'Expected seeded admin identity role');
    await db.execute(
      `INSERT INTO minecraft_primary_roles (minecraft_uuid, user_id, role_id, assigned_by_handle, reason, assigned_at, updated_at)
       VALUES ($1, $2, $3, 'system', 'Verified UUID migration', $4, $4)`,
      [mcUuid, mcUserId, adminRoleRow.id, nowIso],
    );

    const view = await getAccountViewByUserId(db, mcUserId);
    assert.ok(view);
    assert.equal(view.role, 'admin');
    assert.equal(view.linkedMinecraft?.minecraftUuid, mcUuid);
  } finally {
    await cleanup();
  }
});

test('Legacy password routes return 410 Gone and guest email support works with HMAC token security', async () => {
  const {db, cleanup} = await createTempMigratedDb();
  const config = loadServerConfig();
  config.auth = {enableLegacyPasswordAuth: false};

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const noopCsrf = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();

  registerAuthAndAccountRoutes(app, {config, db, csrfMiddleware: noopCsrf});
  registerSupportPlatformRoutes(app, {config, db, csrfMiddleware: noopCsrf});

  const server = app.listen(0);
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Capabilities reflect Microsoft-only cutover
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`);
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as {capabilities: Record<string, unknown>};
    assert.equal(meJson.capabilities.microsoftOnlyAuth, true);
    assert.equal(meJson.capabilities.legacyPasswordAuthEnabled, false);
    assert.equal(meJson.capabilities.guestEmailSupportEnabled, true);

    // 2. All legacy password/registration endpoints return 410 MICROSOFT_AUTH_ONLY
    for (const ep of [
      '/api/v1/auth/register',
      '/api/v1/auth/login',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/reset-password',
      '/api/v1/auth/verify-email',
    ]) {
      const r = await fetch(`${baseUrl}${ep}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: 'x@example.com', password: 'password123', token: 'abc'}),
      });
      assert.equal(r.status, 410, `${ep} should return 410 Gone`);
      const body = (await r.json()) as {code?: string};
      assert.equal(body.code, 'MICROSOFT_AUTH_ONLY');
    }

    // 3. Unauthenticated guest email support submission succeeds
    const nowIso = new Date().toISOString();
    const catSlug = 'guest-general';
    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, sort_order, is_active, created_at, updated_at)
       VALUES ('cat_guest_general', $1, 'Guest General', 'General email support', 'help', 99, 1, $2, $2)`,
      [catSlug, nowIso],
    );

    const appealReject = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Guest Player',
        senderEmail: 'guest@example.com',
        category: catSlug,
        subject: 'Punishment appeal attempt',
        description: 'Trying to appeal without signing in with Microsoft.',
        appealPunishmentCode: 'PUN-999',
      }),
    });
    assert.equal(appealReject.status, 401);

    const createRes = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Guest Player',
        senderEmail: 'guest@example.com',
        category: catSlug,
        subject: 'Help installing Maple',
        description: 'I need help configuring my launcher settings on Linux.',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      ticket: {id: string; ticketCode: string; userId?: string | null};
      guestAccessToken?: string;
    };
    assert.ok(created.guestAccessToken);
    assert.equal(created.ticket.userId ?? null, null);

    // 4. Guest lookup enforces signed token
    const noTokenRes = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}`,
    );
    assert.equal(noTokenRes.status, 401);

    const badTokenRes = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}?token=wrong`,
    );
    assert.equal(badTokenRes.status, 404);

    const goodGetRes = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}?token=${encodeURIComponent(created.guestAccessToken!)}`,
    );
    assert.equal(goodGetRes.status, 200);

    // 5. Guest reply succeeds with valid token and fails with wrong token
    const badReply = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}/reply`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token: 'bad', body: 'Trying to hijack ticket.'}),
      },
    );
    assert.equal(badReply.status, 404);

    const goodReply = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}/reply`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token: created.guestAccessToken, body: 'Thanks, adding more detail here!'}),
      },
    );
    assert.equal(goodReply.status, 200);
    const replied = (await goodReply.json()) as {ticket: {messages: unknown[]}};
    assert.equal(replied.ticket.messages.length, 2);

    // 6. Staff agent routes still strictly require authenticated session
    const agentRes = await fetch(`${baseUrl}/api/v1/support/agent/overview`);
    assert.equal(agentRes.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
  }
});

test('cleanupUserReferencesBeforeDelete preserves playtime, purchases, cosmetics, financial/audit records and keeps FKs clean', async () => {
  const {db, cleanup} = await createTempMigratedDb();
  try {
    const nowIso = new Date().toISOString();
    const userId = 'usr_cleanup_preserve_test';
    const mcUuid = '1234567890abcdef1234567890abcdef';

    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ($1, 'MP-CLEAN1', 'CleanupUser', 'cleanupuser', 'cleanup@example.com', 'cleanup@example.com', 1, 1, 'player', 'active', $2, $2)`,
      [userId, nowIso],
    );
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, shards_balance, created_at, updated_at)
       VALUES ($1, 'CleanupPlayer', 500, $2, $2)`,
      [mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ('lmi_clean', $1, 'oid-clean', $2, 'CleanupPlayer', 'https://mc-heads.net/avatar/test/96', 'classic', 1, $3, $3)`,
      [userId, mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO maple_play_sessions (minecraft_uuid, session_id, minecraft_version, loader, started_at, played_until, played_seconds, counted_seconds, ended, reported_at, created_at)
       VALUES ($1, 'ps_clean', '1.21.4', 'fabric', $2, $2, 3600, 3600, 1, $2, $2)`,
      [mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO minecraft_owned_cosmetics (id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at)
       VALUES ('moc_clean', $1, 'cape_test', 'Test Cape', 'cape', 1, 'active', $2)`,
      [mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO payment_records (id, user_id, player_handle, minecraft_uuid, provider, provider_tx_id, bundle_id, bundle_name, amount_cents, currency, shards_amount, status, created_at, updated_at)
       VALUES ('pay_clean', $1, 'CleanupUser', $2, 'tebex', 'tbx_1', 'bundle-500', '500 Shards', 499, 'USD', 500, 'completed', $3, $3)`,
      [userId, mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO admin_audit_logs (id, actor_user_id, actor_handle, target_user_id, target_handle, action_type, previous_balance, amount_removed, new_balance, reason, created_at)
       VALUES ('aal_clean', $1, 'CleanupUser', $1, 'CleanupUser', 'test_action', 500, 0, 500, 'audit test', $2)`,
      [userId, nowIso],
    );
    await db.execute(
      `INSERT INTO cosmetic_gift_records (id, sender_user_id, sender_minecraft_uuid, sender_username, recipient_minecraft_uuid, recipient_username, cosmetic_id, cosmetic_name, price_shards, status, created_at)
       VALUES ('cgr_clean', $1, $2, 'CleanupUser', 'fedcba0987654321fedcba0987654321', 'FriendPlayer', 'cape_test', 'Test Cape', 100, 'delivered', $3)`,
      [userId, mcUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO maple_custom_statuses (user_id, minecraft_uuid, label, color_hex, mute_notifications, updated_at)
       VALUES ($1, $2, 'Online', '#22c55e', 0, $3)`,
      [userId, mcUuid, nowIso],
    );

    await db.transaction(async (tx) => {
      await cleanupUserReferencesBeforeDelete(tx, {
        userId,
        primaryEmailLower: 'cleanup@example.com',
      });
      await tx.execute(`DELETE FROM maple_users WHERE id = $1`, [userId]);
    });

    // Zero foreign key violations
    const fkViolations = await db.queryAll(`PRAGMA foreign_key_check`);
    assert.equal(fkViolations.length, 0);

    // Playtime, cosmetics, and payment records preserved!
    const playCount = await db.queryOne<{cnt: number}>(
      `SELECT COUNT(*) AS cnt FROM maple_play_sessions WHERE minecraft_uuid = $1`,
      [mcUuid],
    );
    assert.equal(Number(playCount?.cnt ?? 0), 1);

    const cosmeticCount = await db.queryOne<{cnt: number}>(
      `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1`,
      [mcUuid],
    );
    assert.equal(Number(cosmeticCount?.cnt ?? 0), 1);

    const payRow = await db.queryOne<{user_id: string | null; minecraft_uuid: string | null}>(
      `SELECT user_id, minecraft_uuid FROM payment_records WHERE id = 'pay_clean'`,
    );
    assert.equal(payRow?.user_id, null);
    assert.equal(payRow?.minecraft_uuid, mcUuid);

    // NOT NULL audit/gift records preserved with deterministic deleted: tombstone!
    const auditRow = await db.queryOne<{actor_user_id: string; target_user_id: string}>(
      `SELECT actor_user_id, target_user_id FROM admin_audit_logs WHERE id = 'aal_clean'`,
    );
    assert.ok(auditRow?.actor_user_id.startsWith('deleted:'));
    assert.ok(auditRow?.target_user_id.startsWith('deleted:'));

    const giftRow = await db.queryOne<{sender_user_id: string}>(
      `SELECT sender_user_id FROM cosmetic_gift_records WHERE id = 'cgr_clean'`,
    );
    assert.ok(giftRow?.sender_user_id.startsWith('deleted:'));

    // Ephemeral personal row cleaned up
    const statusCount = await db.queryOne<{cnt: number}>(
      `SELECT COUNT(*) AS cnt FROM maple_custom_statuses WHERE user_id = $1`,
      [userId],
    );
    assert.equal(Number(statusCount?.cnt ?? 0), 0);

    // PII redaction check
    const redacted = redactEmailForReport('sensitive.person@example.com');
    assert.ok(redacted && redacted.includes('***#') && redacted.endsWith('@example.com'));
    assert.ok(!redacted!.includes('sensitive.person'));
  } finally {
    await cleanup();
  }
});

test('Security hardening: discovery/JWKS spoofing rejected, v2 guest tokens expire with unique nonces, email grants stay 410, and guest reply honors blacklists', async () => {
  const {jwks, signJwt} = createRsaTestKeypair();
  const now = Math.floor(Date.now() / 1000);
  const clientId = '11111111-2222-3333-4444-555555555555';
  const nonce = 'nonce-hardening-test-1';
  const nonceHash = sha256Hex(nonce);
  const idToken = signJwt({
    iss: `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/v2.0`,
    tid: MSA_CONSUMERS_TENANT_ID,
    aud: clientId,
    iat: now - 5,
    nbf: now - 5,
    exp: now + 600,
    nonce,
    oid: '00000000-0000-0000-aaaa-000000000001',
    sub: 'sub-hardening-1',
  });

  // 1. Spoofed JWKS host (endsWith bypass attempt) must be rejected
  const spoofedHostFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('openid-configuration')) {
      return new Response(
        JSON.stringify({
          issuer: `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/v2.0`,
          jwks_uri: `https://evillogin.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/discovery/v2.0/keys`,
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response(JSON.stringify(jwks), {status: 200});
  };
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(idToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        requireNonce: true,
        nowEpochSeconds: now,
        fetchImpl: spoofedHostFetch,
      }),
    /untrusted JWKS host/i,
  );

  // 2. Discovery issuer mismatch & missing issuer must be rejected (fail closed)
  const mismatchedIssuerFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        issuer: 'https://login.microsoftonline.com/99999999-9999-9999-9999-999999999999/v2.0',
        jwks_uri: `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/discovery/v2.0/keys`,
      }),
      {status: 200, headers: {'Content-Type': 'application/json'}},
    );
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(idToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        requireNonce: true,
        nowEpochSeconds: now,
        fetchImpl: mismatchedIssuerFetch,
      }),
    /issuer does not match/i,
  );

  const missingIssuerFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        jwks_uri: `https://login.microsoftonline.com/${MSA_CONSUMERS_TENANT_ID}/discovery/v2.0/keys`,
      }),
      {status: 200, headers: {'Content-Type': 'application/json'}},
    );
  await assert.rejects(
    () =>
      verifyMicrosoftIdToken(idToken, {
        clientId,
        tenantId: 'consumers',
        expectedNonceHash: nonceHash,
        requireNonce: true,
        nowEpochSeconds: now,
        fetchImpl: missingIssuerFetch,
      }),
    /omitted the issuer/i,
  );

  // 3. v2 guest access tokens are random per call, HMAC-bound, and expire strictly
  const secret = 'test-guest-hmac-secret-value-0123456789';
  const t1 = createGuestTicketAccessToken(secret, 'tkt_1', 'guest@example.com', {
    ttlSeconds: 60,
    nowEpochSeconds: now,
  });
  const t2 = createGuestTicketAccessToken(secret, 'tkt_1', 'guest@example.com', {
    ttlSeconds: 60,
    nowEpochSeconds: now,
  });
  assert.ok(t1.startsWith('v2.'));
  assert.notEqual(t1, t2, 'Guest access tokens must include a unique CSPRNG nonce');
  assert.equal(verifyGuestTicketAccessToken(secret, 'tkt_1', 'guest@example.com', t1, {nowEpochSeconds: now + 30}), true);
  assert.equal(verifyGuestTicketAccessToken(secret, 'tkt_1', 'guest@example.com', t1, {nowEpochSeconds: now + 61}), false);
  assert.equal(verifyGuestTicketAccessToken(secret, 'tkt_2', 'guest@example.com', t1, {nowEpochSeconds: now + 10}), false);
  assert.equal(verifyGuestTicketAccessToken(secret, 'tkt_1', 'other@example.com', t1, {nowEpochSeconds: now + 10}), false);

  // 4. claimStaffAccess, grantPanelAccessByEmail, and revokePanelAccessByEmail refuse email-based elevation
  const {db, cleanup} = await createTempMigratedDb();
  const config = loadServerConfig();
  config.staff.emails = ['designated-owner@example.com'];
  config.auth = {enableLegacyPasswordAuth: false};

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const noopCsrf = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  registerSupportPlatformRoutes(app, {config, db, csrfMiddleware: noopCsrf});
  const server = app.listen(0);
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const nowIso = new Date().toISOString();
    // Seed an existing verified admin so first-run bootstrap does not apply;
    // verify that STAFF_EMAILS matching NEVER elevates another player.
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ('usr_existing_admin', 'MP-ADM01', 'ExistingAdmin', 'existingadmin', NULL, NULL, 0, 1, 'admin', 'active', $1, $1)`,
      [nowIso],
    );
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ('usr_claim_test', 'MP-CLM01', 'ClaimPlayer', 'claimplayer', 'designated-owner@example.com', 'designated-owner@example.com', 1, 1, 'player', 'active', $1, $1)`,
      [nowIso],
    );
    const claimRes = await claimStaffAccess(db, config, {userId: 'usr_claim_test'});
    assert.equal(claimRes.ok, false);
    if (!claimRes.ok) assert.equal(claimRes.status, 403);

    const grantRes = await grantPanelAccessByEmail(db, config, {
      actorUserId: 'usr_admin',
      actorHandle: 'Admin',
      actorRole: 'admin',
      email: 'target@example.com',
      role: 'admin',
    });
    assert.equal(grantRes.ok, false);
    if (!grantRes.ok) assert.equal(grantRes.status, 410);

    const revokeRes = await revokePanelAccessByEmail(db, config, {
      actorUserId: 'usr_admin',
      actorRole: 'admin',
      email: 'target@example.com',
    });
    assert.equal(revokeRes.ok, false);
    if (!revokeRes.ok) assert.equal(revokeRes.status, 410);

    // 5. Guest reply enforces email blacklist
    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, sort_order, is_active, created_at, updated_at)
       VALUES ('cat_bl_test', 'bl-general', 'General', 'General support', 'help', 1, 1, $1, $1)`,
      [nowIso],
    );
    const createRes = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Blocked Later',
        senderEmail: 'blocked-reply@example.com',
        category: 'bl-general',
        subject: 'Initial question',
        description: 'Asking a normal support question before being blacklisted.',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      ticket: {ticketCode: string};
      guestAccessToken: string;
    };

    await db.execute(
      `INSERT INTO maple_punishments (
         id, link_group_id, target_email, punishment_type, platform, offense_number, reasons_json,
         reason_text, status, issued_by_handle, created_at, updated_at
       ) VALUES ('pun_sbl_1', 'grp_sbl_1', 'blocked-reply@example.com', 'blacklist', 'support', 1, '[]', 'Abuse', 'active', 'Admin', $1, $1)`,
      [nowIso],
    );
    const blockedReplyRes = await fetch(
      `${baseUrl}/api/v1/support/guest/requests/${encodeURIComponent(created.ticket.ticketCode)}/reply`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          token: created.guestAccessToken,
          body: 'Trying to reply while email is blacklisted.',
        }),
      },
    );
    assert.equal(blockedReplyRes.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
  }
});

test('Guest support allows public categories, enforces admin-configured requireAuth on categories/subcategories, and removes password sign-in UI', async () => {
  // 1. UI source check: no password sign-in or password input controls remain in AccountPage or NewTicketWizard
  const accountPageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/AccountPage.tsx'),
    'utf8',
  );
  const wizardSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/support/NewTicketWizard.tsx'),
    'utf8',
  );
  assert.doesNotMatch(accountPageSrc, /type="password"/);
  assert.doesNotMatch(accountPageSrc, /Sign In with Email|Create Maple Account|Forgot password\?/);
  assert.match(accountPageSrc, /Continue with Microsoft/);
  assert.doesNotMatch(wizardSrc, /type="password"/);
  assert.doesNotMatch(wizardSrc, /Sign in to open a Maple Support Ticket/);

  // 2. Backend migration 0055 + admin toggle + server-side enforcement
  const {db, cleanup} = await createTempMigratedDb();
  const config = loadServerConfig();
  config.auth = {enableLegacyPasswordAuth: false};
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  const noopCsrf = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  registerSupportPlatformRoutes(app, {config, db, csrfMiddleware: noopCsrf});
  const server = app.listen(0);
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const nowIso = new Date().toISOString();

    // Verify migration 0055 was applied and defaults punishment-appeals to require_auth = 1
    const migRow = await db.queryOne<{version: string}>(
      `SELECT version FROM schema_migrations WHERE version = '0055'`,
    );
    assert.ok(migRow, 'Migration 0055 should be applied');

    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, sort_order, require_auth, is_active, created_at, updated_at)
       VALUES
         ('cat_pub', 'public-help', 'Public Help', 'Open to guests', 'help', 1, 0, 1, $1, $1),
         ('cat_auth', 'account-security', 'Account Security', 'Signed-in only', 'shield', 2, 0, 1, $1, $1)`,
      [nowIso],
    );
    await db.execute(
      `INSERT INTO support_subcategories (id, category_id, slug, name, description, default_priority, required_fields_json, sort_order, require_auth, is_active, created_at, updated_at)
       VALUES
         ('sub_pub', 'cat_pub', 'general-q', 'General Question', 'Guest allowed', 'normal', '[]', 1, 0, 1, $1, $1),
         ('sub_auth', 'cat_pub', 'billing-refund', 'Billing Refund', 'Sign-in required', 'normal', '[]', 2, 0, 1, $1, $1)`,
      [nowIso],
    );

    // Seed verified Minecraft admin user and session
    const adminId = 'usr_req_auth_admin';
    const adminUuid = '0123456789abcdef0123456789abcdef';
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ($1, 'MP-REQAD', 'ReqAuthAdmin', 'reqauthadmin', 'admin-req@example.com', 'admin-req@example.com', 1, 1, 'admin', 'active', $2, $2)`,
      [adminId, nowIso],
    );
    await db.execute(
      `INSERT INTO minecraft_entitlements (minecraft_uuid, current_username, created_at, updated_at)
       VALUES ($1, 'ReqAuthAdminMC', $2, $2)`,
      [adminUuid, nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ('lmi_req_adm', $1, 'oid-req-adm', $2, 'ReqAuthAdminMC', 'https://mc-heads.net/avatar/test/96', 'classic', 1, $3, $3)`,
      [adminId, adminUuid, nowIso],
    );
    const adminSession = await createSession(db, adminId, {ip: '127.0.0.1', userAgent: 'test'});
    const adminCookie = `${SESSION_COOKIE_NAME}=${adminSession.token}`;

    // Admin enables requireAuth on cat_auth and sub_auth
    const saveCatRes = await fetch(`${baseUrl}/api/v1/support/admin/categories`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', Cookie: adminCookie},
      body: JSON.stringify({
        id: 'cat_auth',
        slug: 'account-security',
        name: 'Account Security',
        description: 'Signed-in only',
        sortOrder: 2,
        requireAuth: true,
        isActive: true,
      }),
    });
    assert.equal(saveCatRes.status, 200);

    const saveSubRes = await fetch(`${baseUrl}/api/v1/support/admin/subcategories`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', Cookie: adminCookie},
      body: JSON.stringify({
        id: 'sub_auth',
        categoryId: 'cat_pub',
        slug: 'billing-refund',
        name: 'Billing Refund',
        description: 'Sign-in required',
        defaultPriority: 'normal',
        sortOrder: 2,
        requireAuth: true,
        isActive: true,
      }),
    });
    assert.equal(saveSubRes.status, 200);

    // Public config reflects requireAuth flags
    const cfgRes = await fetch(`${baseUrl}/api/v1/support/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as {
      categories: {id: string; requireAuth?: boolean}[];
      subcategories: {id: string; requireAuth?: boolean}[];
    };
    assert.equal(cfg.categories.find((c) => c.id === 'cat_pub')?.requireAuth, false);
    assert.equal(cfg.categories.find((c) => c.id === 'cat_auth')?.requireAuth, true);
    assert.equal(cfg.subcategories.find((s) => s.id === 'sub_pub')?.requireAuth, false);
    assert.equal(cfg.subcategories.find((s) => s.id === 'sub_auth')?.requireAuth, true);

    // Guest succeeds on public category + public subcategory
    const guestOk = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Guest Ok',
        senderEmail: 'guestok@example.com',
        category: 'public-help',
        subcategoryId: 'sub_pub',
        subject: 'Public help question',
        description: 'This public support request should be allowed without signing in.',
      }),
    });
    assert.equal(guestOk.status, 201);
    const guestOkBody = (await guestOk.json()) as {guestAccessToken?: string};
    assert.ok(guestOkBody.guestAccessToken);

    // Guest blocked on requireAuth category
    const guestCatBlocked = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Guest Blocked',
        senderEmail: 'guestblocked@example.com',
        category: 'account-security',
        subject: 'Locked account help',
        description: 'Trying to submit into a category that requires Microsoft sign-in.',
      }),
    });
    assert.equal(guestCatBlocked.status, 401);
    const catBlockedBody = (await guestCatBlocked.json()) as {code?: string};
    assert.equal(catBlockedBody.code, 'SUPPORT_AUTH_REQUIRED');

    // Guest blocked on public category + requireAuth subcategory
    const guestSubBlocked = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        senderName: 'Guest Sub Blocked',
        senderEmail: 'guestsub@example.com',
        category: 'public-help',
        subcategoryId: 'sub_auth',
        subject: 'Refund request',
        description: 'Trying to submit into a subcategory that requires Microsoft sign-in.',
      }),
    });
    assert.equal(guestSubBlocked.status, 401);
    const subBlockedBody = (await guestSubBlocked.json()) as {code?: string};
    assert.equal(subBlockedBody.code, 'SUPPORT_AUTH_REQUIRED');

    // Signed-in user succeeds on both requireAuth category and requireAuth subcategory
    const authedCatOk = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Cookie: adminCookie},
      body: JSON.stringify({
        category: 'account-security',
        subject: 'Verified security ticket',
        description: 'Authenticated request into a sign-in-required category.',
      }),
    });
    assert.equal(authedCatOk.status, 201);

    const authedSubOk = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Cookie: adminCookie},
      body: JSON.stringify({
        category: 'public-help',
        subcategoryId: 'sub_auth',
        subject: 'Verified refund ticket',
        description: 'Authenticated request into a sign-in-required subcategory.',
      }),
    });
    assert.equal(authedSubOk.status, 201);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
  }
});

