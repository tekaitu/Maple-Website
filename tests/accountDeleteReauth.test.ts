import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'delete-reauth-test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: false,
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
      clientId: 'test-ms-client-id',
      clientSecret: 'test-ms-client-secret',
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'openid profile email XboxLive.signin',
      configured: true,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Support <support@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: false,
    },
    staff: {
      emails: [],
      adminPasscode: 'maple-staff-secret-01',
    },
    tebex: {
      publicToken: null,
      privateKey: null,
      webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: false,
      webhookConfigured: false,
    },
    support: {
      cronSecret: 'test-support-cron-secret-99999999',
    },
  };
}

class CookieJar {
  private cookies = new Map<string, string>();
  capture(res: Response): void {
    const rawHeaders =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    for (const header of rawHeaders) {
      const [pair] = header.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val || header.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }
  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
  get(name: string): string | undefined {
    return this.cookies.get(name);
  }
}

function extractPopupPayload(html: string): Record<string, unknown> {
  const m = html.match(/var payload = (\{.*?\});/);
  assert.ok(m, `Expected popup payload in HTML: ${html.slice(0, 300)}`);
  return JSON.parse(m[1]) as Record<string, unknown>;
}

test('Microsoft reauthentication before account deletion: prompt=login, subject matching, single-use token, cross-user rejection, last-admin guard, and entitlement survival', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  let returnedMsSubject = 'ms-sub-owner-1';

  try {
    await runMigrations(db);
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      oauthOverrides: {
        authenticateMicrosoft: async () => ({
          microsoftSubject: returnedMsSubject,
          microsoftLabel: 'OwnerPlayer',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: '11111111222233334444555566667777',
              username: 'OwnerPlayer',
              skinUrl: 'https://mc-heads.net/avatar/11111111222233334444555566667777/96',
              skinVariant: 'classic',
            },
          },
        }),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const owner = await createVerifiedMicrosoftUser(db, {
        handle: 'DeleteOwner',
        role: 'player',
        microsoftSubject: 'ms-sub-owner-1',
        minecraftUuid: '11111111222233334444555566667777',
        shardsBalance: 750,
      });
      const other = await createVerifiedMicrosoftUser(db, {
        handle: 'OtherUser',
        role: 'player',
        microsoftSubject: 'ms-sub-other-2',
      });
      const soleAdmin = await createVerifiedMicrosoftUser(db, {
        handle: 'SoleAdmin',
        role: 'admin',
        microsoftSubject: 'ms-sub-admin-3',
      });

      // 1. Attempting to delete Microsoft account without reauthToken fails with 403
      const noToken = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: owner.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE'}),
      });
      assert.equal(noToken.status, 403);

      // 2. Forged/invalid token fails
      const forged = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: owner.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE', reauthToken: 'forged-invalid-token-1234567890'}),
      });
      assert.equal(forged.status, 403);

      // 3. Start reauth flow verifies prompt=login, PKCE S256, and nonce
      const ownerJar = new CookieJar();
      ownerJar.capture(new Response(null, {headers: {'set-cookie': owner.cookieHeader!}}));
      const startMismatchRes = await fetch(`${base}/api/v1/account/delete/reauth/start`, {
        method: 'POST',
        headers: {
          Cookie: ownerJar.header(),
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: '{}',
      });
      ownerJar.capture(startMismatchRes);
      assert.equal(startMismatchRes.status, 200);
      const startMismatchJson = (await startMismatchRes.json()) as {authorizationUrl: string};
      const authUrl = new URL(startMismatchJson.authorizationUrl);
      assert.equal(authUrl.searchParams.get('prompt'), 'login');
      assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
      assert.ok(authUrl.searchParams.get('nonce'));
      const mismatchState = authUrl.searchParams.get('state')!;

      // 4. Mismatched Microsoft subject is REJECTED and does not issue a token
      returnedMsSubject = 'ms-sub-wrong-attacker';
      const mismatchCb = await fetch(
        `${base}/api/auth/microsoft/callback?code=ok_code&state=${encodeURIComponent(mismatchState)}`,
        {headers: {Cookie: ownerJar.header()}},
      );
      assert.equal(mismatchCb.status, 403);
      const mismatchPayload = extractPopupPayload(await mismatchCb.text());
      assert.equal(mismatchPayload.ok, false);
      assert.equal(mismatchPayload.mode, 'delete_reauth');
      assert.equal(mismatchPayload.reauthToken, undefined);

      // 5. Matching Microsoft subject succeeds, does NOT rotate session, and issues single-use token
      const originalSessionCookie = ownerJar.get('maple_session');
      returnedMsSubject = 'ms-sub-owner-1';
      const startOkRes = await fetch(`${base}/api/v1/account/delete/reauth/start`, {
        method: 'POST',
        headers: {
          Cookie: ownerJar.header(),
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: '{}',
      });
      ownerJar.capture(startOkRes);
      const okState = new URL(
        ((await startOkRes.json()) as {authorizationUrl: string}).authorizationUrl,
      ).searchParams.get('state')!;

      const okCb = await fetch(
        `${base}/api/auth/microsoft/callback?code=ok_code&state=${encodeURIComponent(okState)}`,
        {headers: {Cookie: ownerJar.header()}},
      );
      assert.equal(okCb.status, 200);
      // Session cookie must NOT be rotated during delete reauth callback
      assert.equal(okCb.headers.get('set-cookie')?.includes('maple_session='), false);
      ownerJar.capture(okCb);
      assert.equal(ownerJar.get('maple_session'), originalSessionCookie);
      const okPayload = extractPopupPayload(await okCb.text());
      assert.equal(okPayload.ok, true);
      assert.equal(okPayload.mode, 'delete_reauth');
      const reauthToken = String(okPayload.reauthToken);
      assert.ok(reauthToken.length >= 32);

      // 6. Cross-user token theft rejected
      const crossUserDel = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: other.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE', reauthToken}),
      });
      assert.equal(crossUserDel.status, 403);

      // 7. Missing confirmText === 'DELETE' rejected WITHOUT consuming the token
      const badConfirm = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: owner.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'delete', reauthToken}),
      });
      assert.equal(badConfirm.status, 400);

      // 8. Valid delete succeeds & preserves UUID entitlements
      const goodDel = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: owner.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE', reauthToken}),
      });
      assert.equal(goodDel.status, 200);

      const deletedUser = await db.queryOne(`SELECT id FROM maple_users WHERE id = $1`, [owner.userId]);
      assert.equal(deletedUser, null);
      const survivingEnt = await db.queryOne<{shards_balance: number}>(
        `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
        [owner.minecraftUuid],
      );
      assert.equal(Number(survivingEnt?.shards_balance), 750);

      // 9. Replayed token fails (already consumed / deleted)
      const replay = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: other.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE', reauthToken}),
      });
      assert.equal(replay.status, 403);

      // 10. Last-admin guard still blocks deletion even with fresh Microsoft reauth
      returnedMsSubject = 'ms-sub-admin-3';
      const adminJar = new CookieJar();
      adminJar.capture(new Response(null, {headers: {'set-cookie': soleAdmin.cookieHeader!}}));
      const adminStart = await fetch(`${base}/api/v1/account/delete/reauth/start`, {
        method: 'POST',
        headers: {
          Cookie: adminJar.header(),
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: '{}',
      });
      adminJar.capture(adminStart);
      const adminState = new URL(
        ((await adminStart.json()) as {authorizationUrl: string}).authorizationUrl,
      ).searchParams.get('state')!;
      const adminCb = await fetch(
        `${base}/api/auth/microsoft/callback?code=ok_code&state=${encodeURIComponent(adminState)}`,
        {headers: {Cookie: adminJar.header()}},
      );
      assert.equal(adminCb.status, 200);
      const adminToken = String(extractPopupPayload(await adminCb.text()).reauthToken);

      const adminDel = await fetch(`${base}/api/v1/account`, {
        method: 'DELETE',
        headers: {
          Cookie: soleAdmin.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({confirmText: 'DELETE', reauthToken: adminToken}),
      });
      assert.equal(adminDel.status, 400);
      const adminStillExists = await db.queryOne(`SELECT id FROM maple_users WHERE id = $1`, [
        soleAdmin.userId,
      ]);
      assert.ok(adminStillExists);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});
