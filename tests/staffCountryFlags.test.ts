import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {createSession, registerWithEmail} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {
  countryCodeToFlagEmoji,
  filterIsoCountries,
  getIsoCountryName,
  ISO_COUNTRIES,
  isValidIsoCountryCode,
  normalizeIsoCountryCode,
} from '../shared/countries.ts';

function makeTestConfig(sqlitePath: string): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    assetCdnUrl: 'https://assets.mapleclient.net',
    approvedAssetCdnHosts: ['mapleclient.net', 'assets.mapleclient.net'],
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath,
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: null,
      guildId: null,
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple <noreply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: true,
    },
    staff: {
      emails: [],
      adminPasscode: null,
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
    r2: {
      accountId: null,
      accessKeyId: null,
      secretAccessKey: null,
      bucketName: null,
      publicBaseUrl: null,
      endpoint: null,
      configured: false,
      publicDeliveryConfigured: false,
    },
  };
}

test('ISO 3166-1 alpha-2 country catalog is complete, unique, searchable, and strictly validated', () => {
  assert.equal(ISO_COUNTRIES.length, 249);
  const codes = new Set(ISO_COUNTRIES.map((c) => c.code));
  assert.equal(codes.size, 249, 'Every country code must be unique');

  for (const country of ISO_COUNTRIES) {
    assert.match(country.code, /^[A-Z]{2}$/);
    assert.ok(country.name.trim().length > 0);
  }

  assert.equal(isValidIsoCountryCode('SA'), true);
  assert.equal(isValidIsoCountryCode('gb'), true);
  assert.equal(isValidIsoCountryCode('XX'), false);
  assert.equal(isValidIsoCountryCode('ZZ'), false);
  assert.equal(isValidIsoCountryCode('USA'), false);
  assert.equal(getIsoCountryName('SA'), 'Saudi Arabia');
  assert.equal(getIsoCountryName('XX'), null);
  assert.equal(countryCodeToFlagEmoji('US'), '🇺🇸');
  assert.equal(countryCodeToFlagEmoji('XX'), null);

  assert.deepEqual(normalizeIsoCountryCode('  sa '), {ok: true, code: 'SA'});
  assert.deepEqual(normalizeIsoCountryCode(''), {ok: true, code: null});
  assert.deepEqual(normalizeIsoCountryCode(null), {ok: true, code: null});
  assert.equal(normalizeIsoCountryCode('XX').ok, false);

  const alandMatches = filterIsoCountries('aland');
  assert.equal(alandMatches[0]?.code, 'AX');

  const saudiMatches = filterIsoCountries('saudi');
  assert.equal(saudiMatches[0]?.code, 'SA');

  const gbExact = filterIsoCountries('gb');
  assert.equal(gbExact[0]?.code, 'GB');
});

test('staff country flag preferences enforce own-only authorization, privacy filtering, CSRF, and audit logging', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-flags-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const config = makeTestConfig(sqlitePath);
  const db = await createDatabase(config);
  let server: ReturnType<import('express').Express['listen']> | null = null;

  try {
    const {app} = await createMapleApiApp({config, db});
    server = app.listen(0);
    await new Promise<void>((resolve) => server!.once('listening', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Create Staff A, Moderator B, and regular Player C
    const regA = await registerWithEmail(db, {
      email: 'staffa@mapleclient.net',
      handle: 'StaffAlpha',
      password: 'Password123!',
    });
    assert.ok(regA.ok);
    const regB = await registerWithEmail(db, {
      email: 'staffb@mapleclient.net',
      handle: 'StaffBravo',
      password: 'Password123!',
    });
    assert.ok(regB.ok);
    const regC = await registerWithEmail(db, {
      email: 'player@mapleclient.net',
      handle: 'RegularPlayer',
      password: 'Password123!',
    });
    assert.ok(regC.ok);

    await db.execute(`UPDATE maple_users SET role = 'staff' WHERE id = $1`, [regA.account.id]);
    await db.execute(`UPDATE maple_users SET role = 'moderator' WHERE id = $1`, [regB.account.id]);

    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO maple_team_members (
         id, user_id, display_name, minecraft_username, minecraft_uuid, role_key,
         title, country_code, show_country_flag, social_url, sort_order,
         created_by_user_id, created_at, updated_at
       ) VALUES
         ($1, $2, 'Alpha', 'AlphaMC', NULL, 'staff', 'Support Lead', NULL, 0, NULL, 0, NULL, $5, $5),
         ($3, $4, 'Bravo', 'BravoMC', NULL, 'staff', 'Mod Lead', NULL, 0, NULL, 1, NULL, $5, $5)`,
      ['team-alpha', regA.account.id, 'team-bravo', regB.account.id, now],
    );

    const sessA = await createSession(db, regA.account.id, {userAgent: 'test', ipAddress: '127.0.0.1'});
    const sessB = await createSession(db, regB.account.id, {userAgent: 'test', ipAddress: '127.0.0.1'});
    const sessC = await createSession(db, regC.account.id, {userAgent: 'test', ipAddress: '127.0.0.1'});
    const cookieA = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessA.token)}`;
    const cookieB = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessB.token)}`;
    const cookieC = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessC.token)}`;

    // 1. Unauthenticated -> 401
    const unauthGet = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`);
    assert.equal(unauthGet.status, 401);

    // 2. Non-staff player -> 403
    const playerGet = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      headers: {Cookie: cookieC},
    });
    assert.equal(playerGet.status, 403);

    // 3. Missing CSRF header on PUT -> 403
    const noCsrf = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {Cookie: cookieA, 'Content-Type': 'application/json'},
      body: JSON.stringify({countryCode: 'SA', showCountryFlag: true}),
    });
    assert.equal(noCsrf.status, 403);

    // 4. Geo headers are never inferred into a country selection
    const initialA = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      headers: {Cookie: cookieA, 'cf-ipcountry': 'DE', 'x-vercel-ip-country': 'FR'},
    });
    assert.equal(initialA.status, 200);
    const initialABody = (await initialA.json()) as {
      countryCode: string | null;
      showCountryFlag: boolean;
      linkedTeamMember: {id: string} | null;
    };
    assert.equal(initialABody.countryCode, null);
    assert.equal(initialABody.showCountryFlag, false);
    assert.equal(initialABody.linkedTeamMember?.id, 'team-alpha');

    // 5. Invalid ISO code -> 400; non-boolean visibility -> 400
    const badIso = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'XX', showCountryFlag: true}),
    });
    assert.equal(badIso.status, 400);

    const badBool = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'SA', showCountryFlag: 'yes'}),
    });
    assert.equal(badBool.status, 400);

    // 6. Staff A sets SA + visible; Staff B sets GB + hidden
    const saveA = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'sa', showCountryFlag: true}),
    });
    assert.equal(saveA.status, 200);
    const saveABody = (await saveA.json()) as {
      countryCode: string | null;
      showCountryFlag: boolean;
      auditLogId: string;
    };
    assert.equal(saveABody.countryCode, 'SA');
    assert.equal(saveABody.showCountryFlag, true);
    assert.ok(saveABody.auditLogId);

    const saveB = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieB,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'GB', showCountryFlag: false}),
    });
    assert.equal(saveB.status, 200);

    // 7. Public Staff List shows Alpha's SA flag, hides Bravo's GB flag completely
    const publicRes = await fetch(`${baseUrl}/api/v1/team`);
    assert.equal(publicRes.status, 200);
    const publicBody = (await publicRes.json()) as {
      members: Array<{id: string; countryCode: string | null; userId?: string; showCountryFlag?: boolean}>;
    };
    const pubAlpha = publicBody.members.find((m) => m.id === 'team-alpha');
    const pubBravo = publicBody.members.find((m) => m.id === 'team-bravo');
    assert.equal(pubAlpha?.countryCode, 'SA');
    assert.equal(pubAlpha?.userId, undefined);
    assert.equal(pubAlpha?.showCountryFlag, undefined);
    assert.equal(pubBravo?.countryCode, null, 'Hidden country code must not leak in public API');

    // 8. Staff A cannot tamper with Staff B's preference via own endpoint or team PATCH
    const tamperUser = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({
        userId: regB.account.id,
        countryCode: 'US',
        showCountryFlag: true,
      }),
    });
    assert.equal(tamperUser.status, 403);

    const tamperTeamId = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({
        teamMemberId: 'team-bravo',
        countryCode: 'US',
        showCountryFlag: true,
      }),
    });
    assert.equal(tamperTeamId.status, 403);

    const tamperPatchCountry = await fetch(`${baseUrl}/api/v1/staff/team/team-bravo`, {
      method: 'PATCH',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'US'}),
    });
    assert.equal(tamperPatchCountry.status, 403);

    const tamperPatchShow = await fetch(`${baseUrl}/api/v1/staff/team/team-bravo`, {
      method: 'PATCH',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({showCountryFlag: true}),
    });
    assert.equal(tamperPatchShow.status, 403);

    // Non-flag field edit by Staff A still works and preserves Bravo's flag preference untouched
    const editTitleOk = await fetch(`${baseUrl}/api/v1/staff/team/team-bravo`, {
      method: 'PATCH',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({title: 'Senior Moderator'}),
    });
    assert.equal(editTitleOk.status, 200);

    // 9. Staff A turns off visibility -> immediately hidden publicly
    const hideA = await fetch(`${baseUrl}/api/v1/staff/profile/country-flag`, {
      method: 'PUT',
      headers: {
        Cookie: cookieA,
        'Content-Type': 'application/json',
        'X-Requested-With': 'maple-web',
      },
      body: JSON.stringify({countryCode: 'SA', showCountryFlag: false}),
    });
    assert.equal(hideA.status, 200);

    const publicAfterHide = (await (await fetch(`${baseUrl}/api/v1/team`)).json()) as {
      members: Array<{id: string; countryCode: string | null}>;
    };
    assert.equal(publicAfterHide.members.find((m) => m.id === 'team-alpha')?.countryCode, null);

    // 10. Audit log recorded all 3 preference changes
    const audits = await db.queryAll<{action_type: string; actor_user_id: string}>(
      `SELECT action_type, actor_user_id FROM admin_audit_logs WHERE action_type = 'staff_country_flag_updated'`,
    );
    assert.equal(audits.length, 3);
  } finally {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
