import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {ensureMinecraftEntitlementRow} from '../server/services/accountRepo.ts';
import {
  getPlayerEntitlementSummary,
  revokeEntitlementById,
} from '../server/services/entitlementsRepo.ts';
import {createPunishment} from '../server/services/punishmentsRepo.ts';
import {computeTebexWebhookSignature} from '../server/services/tebexService.ts';

function buildSecurityTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    sessionSecret: 'security-regression-session-secret-0123456789abcdef0123456789',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: 'sec-discord-client',
      clientSecret: 'sec-discord-secret',
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
      configured: true,
      botSecret: null,
      botToken: null,
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: 'eacfd73b-93b5-4f1c-81ec-889620103c1f',
      clientSecret: 'sec-ms-secret',
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: true,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Test <no-reply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: true,
      provider: 'smtp',
      allowDevPreview: false,
    },
    staff: {
      emails: ['secadmin@mapleclient.net'],
      adminPasscode: 'sec-staff-passcode-01',
    },
    tebex: {
      publicToken: 'pub_sec_token',
      privateKey: 'priv_sec_key',
      webhookSecret: 'whsec_sec_secret_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: true,
      packageMappings: {'bundle-1200': '700001'},
      configured: true,
      webhookConfigured: true,
    },
    ...overrides,
  };
}

test('Security regression: bundle entitlement LIKE wildcard escaping prevents revoking sibling cosmetic grants', async () => {
  const db = createDatabase(buildSecurityTestConfig());
  try {
    await runMigrations(db);
    const mcUuid = '11111111222243338444555555555555';
    const nowIso = new Date().toISOString();
    await ensureMinecraftEntitlementRow(db, {minecraftUuid: mcUuid, username: 'WildcardTest'});

    await db.execute(
      `INSERT INTO store_cosmetic_catalog (
         id, slug, name, category, description, price_shards, price_usd_cents,
         bbmodel_json, bbmodel_filename, cube_count, texture_count, compatibility,
         tebex_package_id, is_published, sort_order, created_at, updated_at
       ) VALUES
         ('cos_bundle_item', 'cos-bundle-item', 'Bundle Item', 'cloaks', '', 100, 100, '{}', 'bundle.bbmodel', 0, 0, '1.8.9 - 1.21.4+', NULL, 1, 10, $1, $1),
         ('cos_sibling_item', 'cos-sibling-item', 'Sibling Item', 'hats', '', 100, 100, '{}', 'sibling.bbmodel', 0, 0, '1.8.9 - 1.21.4+', NULL, 1, 20, $1, $1)`,
      [nowIso],
    );

    const parentId = 'grant_%_bundle';
    const childId = `${parentId}_cos_bundle_item`;
    const siblingId = 'grant_X_bundle_cos_sibling_item';

    await db.execute(
      `INSERT INTO minecraft_entitlement_grants (
         id, minecraft_uuid, entitlement_type, item_key, source, status, granted_at, created_at, updated_at
       ) VALUES
         ($1, $2, 'cosmetic_bundle', 'test_bundle', 'admin_grant', 'active', $3, $3, $3),
         ($4, $2, 'cosmetic', 'cos_bundle_item', 'admin_grant', 'active', $3, $3, $3),
         ($5, $2, 'cosmetic', 'cos_sibling_item', 'admin_grant', 'active', $3, $3, $3)`,
      [parentId, mcUuid, nowIso, childId, siblingId],
    );
    await db.execute(
      `INSERT INTO minecraft_owned_cosmetics (
         id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped, status, granted_at
       ) VALUES
         ('own_1', $1, 'cos_bundle_item', 'Bundle Item', 'cosmetic', 0, 'active', $2),
         ('own_2', $1, 'cos_sibling_item', 'Sibling Item', 'cosmetic', 0, 'active', $2)`,
      [mcUuid, nowIso],
    );

    const res = await revokeEntitlementById(db, {
      grantId: parentId,
      revokedByUserId: null,
      reason: 'Wildcard isolation check',
      nowIso,
    });
    assert.equal(res.ok, true);

    const summary = await getPlayerEntitlementSummary(db, mcUuid);
    assert.ok(summary);
    assert.equal(summary.ownedCosmeticIds.includes('cos_bundle_item'), false);
    assert.equal(summary.ownedCosmeticIds.includes('cos_sibling_item'), true);
  } finally {
    await db.close();
  }
});

test('Security regression: Tebex IP verification ignores spoofed X-Forwarded-For and rejects untrusted peer IP', async () => {
  const cfg = buildSecurityTestConfig({
    tebex: {
      publicToken: 'pub_sec_token',
      privateKey: 'priv_sec_key',
      webhookSecret: 'whsec_sec_secret_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: true,
      packageMappings: {'bundle-1200': '700001'},
      configured: true,
      webhookConfigured: true,
    },
  });
  const {app, db} = await createMapleApiApp({config: cfg});
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const body = JSON.stringify({
      id: 'wh_spoof_test',
      type: 'validation.webhook',
      subject: {},
    });
    const res = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '18.209.80.3',
        'X-Signature': computeTebexWebhookSignature(body, cfg.tebex.webhookSecret!),
      },
      body,
    });
    assert.equal(res.status, 404);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});

test('Security regression: Host header poisoning does not alter password-reset email links or OAuth redirect_uri', async () => {
  const capturedResetBaseUrls: string[] = [];
  const cfg = buildSecurityTestConfig();
  const {app, db} = await createMapleApiApp({
    config: cfg,
    mailerHooks: {
      sendPasswordReset: async (_c, params) => {
        capturedResetBaseUrls.push(params.baseUrl);
        return {sent: true, provider: 'smtp'};
      },
    },
  });
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const reg = await fetch(`${url}/api/v1/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({
        handle: 'HostTestUser',
        email: 'hosttest@mapleclient.net',
        password: 'StrongPassword!123',
      }),
    });
    assert.equal(reg.status, 410);
    assert.equal(((await reg.json()) as {code?: string}).code, 'MICROSOFT_AUTH_ONLY');

    const httpMod = await import('node:http');
    const port = (srv.address() as AddressInfo).port;
    const rawPost = (reqPath: string, payload: unknown, extraHeaders: Record<string, string>) =>
      new Promise<{status: number; text: string}>((resolve, reject) => {
        const bodyStr = JSON.stringify(payload);
        const req = httpMod.request(
          {
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': String(Buffer.byteLength(bodyStr)),
              'X-Requested-With': 'maple-web',
              ...extraHeaders,
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
            res.on('end', () => {
              resolve({status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8')});
            });
          },
        );
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
      });

    const forgot = await rawPost(
      '/api/v1/auth/forgot-password',
      {email: 'hosttest@mapleclient.net'},
      {
        Host: 'evil.attacker.example',
        'X-Forwarded-Host': 'evil.attacker.example',
      },
    );
    assert.equal(forgot.status, 410);
    assert.equal((JSON.parse(forgot.text) as {code?: string}).code, 'MICROSOFT_AUTH_ONLY');
    assert.equal(capturedResetBaseUrls.length, 0);

    const oauthStart = await rawPost(
      '/api/v1/oauth/microsoft/start',
      {mode: 'login'},
      {
        Host: 'evil.attacker.example',
        'X-Forwarded-Host': 'evil.attacker.example',
      },
    );
    assert.equal(oauthStart.status, 200);
    const oauthJson = JSON.parse(oauthStart.text) as {authorizationUrl: string};
    const redirectUri = new URL(oauthJson.authorizationUrl).searchParams.get('redirect_uri');
    assert.equal(redirectUri, 'https://mapleclient.net/api/auth/microsoft/callback');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});

test('Security regression: revokeAll via refreshToken revokes all sessions & /client/player exposes hasActivePunishments', async () => {
  const mcUuid = 'aaaaaaaaaaaaaaaa4aaaaaaaaaaaaaaa';
  const cfg = buildSecurityTestConfig();
  const mockMinecraftFetch: typeof fetch = async (input) => {
    const u = typeof input === 'string' ? input : input.toString();
    if (u.includes('/minecraft/profile')) {
      return new Response(
        JSON.stringify({
          id: mcUuid,
          name: 'PunishedHero',
          skins: [{state: 'ACTIVE', variant: 'CLASSIC', url: 'https://textures.minecraft.net/texture/abc'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response('{}', {status: 404});
  };

  const {app, db} = await createMapleApiApp({
    config: cfg,
    minecraftFetch: mockMinecraftFetch,
  });
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const ex1 = await fetch(`${url}/api/v1/client/auth/exchange`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({minecraftAccessToken: 'mc_tok_1', deviceLabel: 'Device 1'}),
    });
    assert.equal(ex1.status, 200);
    const s1 = (await ex1.json()) as {accessToken: string; refreshToken: string};

    const ex2 = await fetch(`${url}/api/v1/client/auth/exchange`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({minecraftAccessToken: 'mc_tok_2', deviceLabel: 'Device 2'}),
    });
    assert.equal(ex2.status, 200);
    const s2 = (await ex2.json()) as {accessToken: string; refreshToken: string};

    // Initially hasActivePunishments === false
    const playerBefore = await fetch(`${url}/api/v1/client/player`, {
      headers: {Authorization: `Bearer ${s1.accessToken}`},
    });
    assert.equal(playerBefore.status, 200);
    const playerBeforeJson = (await playerBefore.json()) as {hasActivePunishments: boolean};
    assert.equal(playerBeforeJson.hasActivePunishments, false);

    // Issue an active punishment targeting this Minecraft UUID
    const created = await createPunishment(
      db,
      {userId: null, handle: 'SecMod'},
      {
        targetMinecraftUuid: mcUuid,
        targetMinecraftUsername: 'PunishedHero',
        punishmentType: 'block',
        platform: 'account',
        reasonText: 'Security regression punishment flag test',
      },
    );
    assert.equal(created.ok, true);

    const playerAfter = await fetch(`${url}/api/v1/client/player`, {
      headers: {Authorization: `Bearer ${s1.accessToken}`},
    });
    assert.equal(playerAfter.status, 200);
    const playerAfterJson = (await playerAfter.json()) as {hasActivePunishments: boolean};
    assert.equal(playerAfterJson.hasActivePunishments, true);

    // Revoke all sessions using only s1.refreshToken + revokeAll: true
    const revAll = await fetch(`${url}/api/v1/client/auth/revoke`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({refreshToken: s1.refreshToken, revokeAll: true}),
    });
    assert.equal(revAll.status, 200);

    // Both Device 1 and Device 2 access tokens must now be rejected
    const check1 = await fetch(`${url}/api/v1/client/identity`, {
      headers: {Authorization: `Bearer ${s1.accessToken}`},
    });
    const check2 = await fetch(`${url}/api/v1/client/identity`, {
      headers: {Authorization: `Bearer ${s2.accessToken}`},
    });
    assert.equal(check1.status, 401);
    assert.equal(check2.status, 401);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});
