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
  detectSocialKind,
  getTeamEmoteLabel,
  getTeamRoleSpec,
  groupTeamMembersByDepartment,
  groupTeamMembersByRole,
  isValidTeamEmotePreference,
  normalizeCountryCode,
  normalizeSafeExternalUrl,
  normalizeTeamEmotePreference,
  normalizeTeamUuid,
  TEAM_DEPARTMENTS,
  TEAM_EMOTE_KEYS,
  TEAM_EMOTE_OPTIONS,
  validateTeamMemberInput,
  type TeamMemberDto,
} from '../shared/teamRoster.ts';
import {resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';
import {buildPath, parseLocation} from '../src/lib/router.ts';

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
      guildId: '1',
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
      emails: ['admin@mapleclient.net'],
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

test('team roster shared helpers validate inputs and group roles', async (t) => {
  await t.test('validateTeamMemberInput accepts valid owner and QA entries', () => {
    const owner = validateTeamMemberInput({
      displayName: 'MapleBoss',
      minecraftUsername: 'Maple_Boss',
      roleKey: 'owner',
      title: 'Founder',
      countryCode: 'us',
      socialUrl: 'https://x.com/mapleboss',
      sortOrder: 1,
    });
    assert.equal(owner.ok, true);
    if (owner.ok) {
      assert.equal(owner.value.roleKey, 'owner');
      assert.equal(owner.value.countryCode, 'US');
      assert.equal(owner.value.socialUrl, 'https://x.com/mapleboss');
      assert.equal(owner.value.sortOrder, 1);
    }

    const qa = validateTeamMemberInput({
      displayName: 'QA_Hero',
      minecraftUsername: 'QA_Hero1',
      roleKey: 'QA',
      title: 'Lead Tester',
      countryCode: 'ca',
      socialUrl: 'https://github.com/qahero',
      sortOrder: 0,
    });
    assert.equal(qa.ok, true);
    if (qa.ok) {
      assert.equal(qa.value.roleKey, 'qa');
      assert.equal(qa.value.countryCode, 'CA');
    }
  });

  await t.test('validateTeamMemberInput rejects unsafe URLs, invalid usernames, roles, and sort order', () => {
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Bad User',
        minecraftUsername: 'bad name!',
        roleKey: 'owner',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Bad Role',
        minecraftUsername: 'ValidName',
        roleKey: 'supervillain',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'XSS Link',
        minecraftUsername: 'ValidName',
        roleKey: 'moderator',
        socialUrl: 'javascript:alert(1)',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Data Link',
        minecraftUsername: 'ValidName',
        roleKey: 'helper',
        socialUrl: 'data:text/html,<script>alert(1)</script>',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Cred URL',
        minecraftUsername: 'ValidName',
        roleKey: 'translator',
        socialUrl: 'https://user:pass@example.com',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Bad Country',
        minecraftUsername: 'ValidName',
        roleKey: 'client_developer',
        countryCode: 'USA',
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Bad Sort',
        minecraftUsername: 'ValidName',
        roleKey: 'web_developer',
        sortOrder: -1,
      }).ok,
      false,
    );
    assert.equal(
      validateTeamMemberInput({
        displayName: 'Float Sort',
        minecraftUsername: 'ValidName',
        roleKey: 'department_head',
        sortOrder: 1.5,
      }).ok,
      false,
    );
  });

  await t.test('utility helpers normalize URLs, countries, flags, UUIDs, and social kinds', () => {
    assert.deepEqual(normalizeSafeExternalUrl(''), {ok: true, url: null});
    assert.deepEqual(normalizeCountryCode('gb'), {ok: true, code: 'GB'});
    assert.equal(countryCodeToFlagEmoji('US'), '🇺🇸');
    assert.equal(countryCodeToFlagEmoji('invalid'), null);
    assert.equal(detectSocialKind('https://x.com/maple'), 'x');
    assert.equal(detectSocialKind('https://github.com/tekaitu'), 'github');
    assert.equal(detectSocialKind('https://discord.gg/maple'), 'discord');
    assert.equal(detectSocialKind('https://mapleclient.net'), 'link');
    assert.equal(
      normalizeTeamUuid('12345678-1234-1234-1234-1234567890ab'),
      '123456781234123412341234567890ab',
    );
    assert.equal(normalizeTeamUuid('not-a-uuid'), null);
  });

  await t.test('emote library exposes 15 distinct emotes plus auto/none and validates preferences', () => {
    assert.equal(TEAM_EMOTE_KEYS.length, 15);
    assert.equal(new Set(TEAM_EMOTE_KEYS).size, 15);
    assert.equal(TEAM_EMOTE_OPTIONS.length, 17);
    assert.equal(isValidTeamEmotePreference('auto'), true);
    assert.equal(isValidTeamEmotePreference('none'), true);
    assert.equal(isValidTeamEmotePreference('dance'), true);
    assert.equal(isValidTeamEmotePreference('DANCE'), true);
    assert.equal(isValidTeamEmotePreference('backflip_invalid'), false);
    assert.equal(normalizeTeamEmotePreference('SPIN'), 'spin');
    assert.equal(normalizeTeamEmotePreference('unknown'), 'auto');
    assert.equal(getTeamEmoteLabel('dab'), 'Dab');
    assert.equal(getTeamEmoteLabel('none'), 'Idle Only');
    assert.equal(getTeamEmoteLabel(undefined), 'Random (All)');

    const validDefault = validateTeamMemberInput({
      displayName: 'DefaultEmote',
      minecraftUsername: 'DefaultEmote',
      roleKey: 'owner',
    });
    assert.equal(validDefault.ok, true);
    if (validDefault.ok) {
      assert.equal(validDefault.value.emoteKey, 'auto');
    }

    const validExplicit = validateTeamMemberInput({
      displayName: 'CustomEmote',
      minecraftUsername: 'CustomEmote',
      roleKey: 'qa',
      emoteKey: 'flex',
    });
    assert.equal(validExplicit.ok, true);
    if (validExplicit.ok) {
      assert.equal(validExplicit.value.emoteKey, 'flex');
    }

    const invalidEmote = validateTeamMemberInput({
      displayName: 'BadEmote',
      minecraftUsername: 'BadEmote',
      roleKey: 'qa',
      emoteKey: 'not_an_emote',
    });
    assert.equal(invalidEmote.ok, false);
  });

  await t.test('groupTeamMembersByDepartment matches exact 5-department hierarchy and omits empty groups', () => {
    assert.deepEqual(
      TEAM_DEPARTMENTS.map((d) => d.key),
      ['admin', 'developer', 'director', 'supervision', 'production'],
    );
    const base: Omit<TeamMemberDto, 'id' | 'displayName' | 'roleKey' | 'sortOrder'> = {
      minecraftUsername: 'PlayerOne',
      minecraftUuid: null,
      title: null,
      countryCode: null,
      socialUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const groupedRoles = groupTeamMembersByRole([
      {...base, id: '1', displayName: 'Zoe', roleKey: 'qa', sortOrder: 5},
      {...base, id: '2', displayName: 'Alpha', roleKey: 'qa', sortOrder: 5},
      {...base, id: '3', displayName: 'First', roleKey: 'qa', sortOrder: 1},
      {...base, id: '4', displayName: 'Boss', roleKey: 'owner', sortOrder: 0},
      {...base, id: '5', displayName: 'tekaitu', roleKey: 'founder', sortOrder: 0},
    ]);
    assert.deepEqual(
      groupedRoles.map((g) => g.role.key),
      ['founder', 'owner', 'qa'],
    );
    assert.deepEqual(
      groupedRoles[2].members.map((m) => m.displayName),
      ['First', 'Alpha', 'Zoe'],
    );

    const groupedDepts = groupTeamMembersByDepartment([
      {...base, id: 't1', displayName: 'Poly', roleKey: 'translator', sortOrder: 0},
      {...base, id: 'a1', displayName: 'Draw', roleKey: 'artist', sortOrder: 0},
      {...base, id: 'q1', displayName: 'Bug', roleKey: 'qa', sortOrder: 0},
      {...base, id: 'h1', displayName: 'Help', roleKey: 'helper', sortOrder: 0},
      {...base, id: 'm1', displayName: 'Mod', roleKey: 'moderator', sortOrder: 0},
      {...base, id: 'dh1', displayName: 'Head', roleKey: 'department_head', sortOrder: 0},
      {...base, id: 'cd1', displayName: 'Dir', roleKey: 'creative_director', sortOrder: 0},
      {...base, id: 'wd1', displayName: 'Web', roleKey: 'web_developer', sortOrder: 0},
      {...base, id: 'dev1', displayName: 'Cli', roleKey: 'client_developer', sortOrder: 0},
      {...base, id: 'mg1', displayName: 'Mgr', roleKey: 'manager', sortOrder: 0},
      {...base, id: 'ow1', displayName: 'Own', roleKey: 'owner', sortOrder: 0},
      {...base, id: 'fn1', displayName: 'tekaitu', roleKey: 'founder', sortOrder: 0},
    ]);
    assert.deepEqual(
      groupedDepts.map((d) => ({
        dept: d.department.key,
        roles: d.roles.map((r) => r.role.key),
      })),
      [
        {dept: 'admin', roles: ['founder', 'owner', 'manager']},
        {dept: 'developer', roles: ['client_developer', 'web_developer']},
        {dept: 'director', roles: ['creative_director', 'department_head']},
        {dept: 'supervision', roles: ['moderator', 'helper']},
        {dept: 'production', roles: ['qa', 'artist', 'translator']},
      ],
    );

    // Legacy aliases resolve cleanly without crashing
    assert.equal(getTeamRoleSpec('developer').key, 'client_developer');
    assert.equal(getTeamRoleSpec('staff').key, 'moderator');
    assert.equal(getTeamRoleSpec('agent').key, 'helper');
    assert.equal(getTeamRoleSpec('admin').key, 'manager');
  });

  await t.test('router and link preview map /team and /staff-team cleanly', () => {
    assert.equal(parseLocation('/team', '').page, 'team');
    assert.equal(parseLocation('/staff-team', '').page, 'team');
    assert.equal(buildPath('team'), '/team');
    assert.equal(resolveLinkPreviewForPath('/team').routeKey, 'team');
  });

  await t.test('old homepage TeamSection is removed and dedicated TeamPage is wired', () => {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/TeamSection.tsx')), false);
    const homeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/HomePage.tsx'), 'utf8');
    assert.equal(homeSrc.includes('TeamSection'), false);
    const navSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/HomepageSectionsNav.tsx'), 'utf8');
    assert.equal(navSrc.includes("id: 'team'"), false);
  });
});

test('team roster API enforces RBAC, validates input, and supports full CRUD', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-team-test-'));
  const sqlitePath = path.join(tmpDir, 'team.sqlite');
  const config = makeTestConfig(sqlitePath);
  const db = createDatabase(config);
  const {app} = await createMapleApiApp({
    config,
    db,
    minecraftFetch: async (url) => {
      const urlStr = String(url);
      if (urlStr.includes('api.mojang.com/users/profiles/minecraft/')) {
        return new Response(
          JSON.stringify({id: '069a79f444e94726a5befca90e38aaf5', name: 'ResolvedName'}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response('', {status: 404});
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Public GET returns the 4 seeded members without private fields
    const pubRes = await fetch(`${baseUrl}/api/v1/team`);
    assert.equal(pubRes.status, 200);
    const pubJson = (await pubRes.json()) as {
      members: Array<Record<string, unknown>>;
      roles: Array<{key: string}>;
      departments: Array<{key: string}>;
    };
    assert.equal(pubJson.members.length, 4);
    assert.deepEqual(
      pubJson.departments.map((d) => d.key),
      ['admin', 'developer', 'director', 'supervision', 'production'],
    );
    assert.ok(pubJson.roles.some((r) => r.key === 'owner'));
    assert.ok(pubJson.roles.some((r) => r.key === 'client_developer'));
    assert.ok(pubJson.roles.some((r) => r.key === 'web_developer'));
    assert.ok(pubJson.roles.some((r) => r.key === 'creative_director'));
    assert.ok(pubJson.roles.some((r) => r.key === 'department_head'));
    assert.ok(pubJson.roles.some((r) => r.key === 'moderator'));
    assert.ok(pubJson.roles.some((r) => r.key === 'helper'));
    assert.ok(pubJson.roles.some((r) => r.key === 'qa'));
    assert.ok(pubJson.roles.some((r) => r.key === 'artist'));
    assert.ok(pubJson.roles.some((r) => r.key === 'translator'));
    for (const member of pubJson.members) {
      assert.equal('createdByUserId' in member, false);
      assert.equal('email' in member, false);
      assert.equal('passwordHash' in member, false);
    }

    // Create accounts across roles
    const createAccount = async (email: string, handle: string, role: string) => {
      const reg = await registerWithEmail(db, {
        email,
        handle,
        password: 'StrongPassword!12345',
      });
      assert.equal(reg.ok, true);
      if (!reg.ok) throw new Error('Registration failed');
      await db.execute(`UPDATE maple_users SET role = $1 WHERE id = $2`, [role, reg.account.id]);
      const session = await createSession(db, reg.account.id, {userAgent: 'test'});
      return {id: reg.account.id, cookie: `${SESSION_COOKIE_NAME}=${session.token}`};
    };

    const admin = await createAccount('admin@mapleclient.net', 'team_admin', 'admin');
    const staff = await createAccount('staff@mapleclient.net', 'team_staff', 'staff');
    const mod = await createAccount('mod@mapleclient.net', 'team_mod', 'moderator');
    const player = await createAccount('player@example.com', 'team_player', 'player');

    const csrfHeaders = (cookie?: string) => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'maple-web',
      ...(cookie ? {Cookie: cookie} : {}),
    });

    // Unauthenticated mutations rejected
    const unauthPost = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(),
      body: JSON.stringify({
        displayName: 'Ghost',
        minecraftUsername: 'GhostUser',
        roleKey: 'owner',
      }),
    });
    assert.equal(unauthPost.status, 401);

    // Player cannot view staff list or mutate
    const playerList = await fetch(`${baseUrl}/api/v1/staff/team`, {
      headers: {Cookie: player.cookie},
    });
    assert.equal(playerList.status, 403);

    const playerPost = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(player.cookie),
      body: JSON.stringify({
        displayName: 'PlayerHack',
        minecraftUsername: 'PlayerHack',
        roleKey: 'owner',
      }),
    });
    assert.equal(playerPost.status, 403);

    // Moderator cannot add/edit/remove team members
    const modPost = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(mod.cookie),
      body: JSON.stringify({
        displayName: 'ModTry',
        minecraftUsername: 'ModTry',
        roleKey: 'qa',
      }),
    });
    assert.equal(modPost.status, 403);

    // Missing CSRF header rejected
    const noCsrfPost = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Cookie: admin.cookie},
      body: JSON.stringify({
        displayName: 'NoCsrf',
        minecraftUsername: 'NoCsrf',
        roleKey: 'qa',
      }),
    });
    assert.equal(noCsrfPost.status, 403);

    // Invalid payload rejected by server validation
    const badPost = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(admin.cookie),
      body: JSON.stringify({
        displayName: 'Bad',
        minecraftUsername: 'ValidName',
        roleKey: 'qa',
        socialUrl: 'javascript:alert(1)',
      }),
    });
    assert.equal(badPost.status, 400);

    // Admin adds an Owner
    const addOwnerRes = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(admin.cookie),
      body: JSON.stringify({
        displayName: 'NewOwner',
        minecraftUsername: 'NewOwnerMC',
        roleKey: 'owner',
        title: 'Co-Founder',
        countryCode: 'US',
        socialUrl: 'https://x.com/newowner',
        sortOrder: 2,
      }),
    });
    assert.equal(addOwnerRes.status, 201);
    const addedOwner = (await addOwnerRes.json()) as {member: TeamMemberDto};
    assert.equal(addedOwner.member.displayName, 'NewOwner');
    assert.equal(addedOwner.member.minecraftUsername, 'NewOwnerMC');
    assert.equal(addedOwner.member.roleKey, 'owner');
    assert.equal(addedOwner.member.minecraftUuid, '069a79f444e94726a5befca90e38aaf5');

    // Staff adds a QA Team member with an assigned emote
    const addQaRes = await fetch(`${baseUrl}/api/v1/staff/team`, {
      method: 'POST',
      headers: csrfHeaders(staff.cookie),
      body: JSON.stringify({
        displayName: 'QaLead',
        minecraftUsername: 'QaLeadMC',
        roleKey: 'qa',
        title: 'QA Lead',
        countryCode: 'CA',
        sortOrder: 0,
        emoteKey: 'dance',
      }),
    });
    assert.equal(addQaRes.status, 201);
    const addedQa = (await addQaRes.json()) as {member: TeamMemberDto};
    assert.equal(addedQa.member.roleKey, 'qa');
    assert.equal(addedQa.member.emoteKey, 'dance');

    // Admin updates QA member username & title without overwriting emoteKey
    const patchRes = await fetch(`${baseUrl}/api/v1/staff/team/${encodeURIComponent(addedQa.member.id)}`, {
      method: 'PATCH',
      headers: csrfHeaders(admin.cookie),
      body: JSON.stringify({
        displayName: 'QaLeadUpdated',
        minecraftUsername: 'QaLeadV2',
        title: 'Principal QA',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as {member: TeamMemberDto};
    assert.equal(patched.member.displayName, 'QaLeadUpdated');
    assert.equal(patched.member.minecraftUsername, 'QaLeadV2');
    assert.equal(patched.member.title, 'Principal QA');
    assert.equal(patched.member.roleKey, 'qa');
    assert.equal(patched.member.emoteKey, 'dance');

    // Quick PATCH updates emoteKey cleanly
    const patchEmoteRes = await fetch(`${baseUrl}/api/v1/staff/team/${encodeURIComponent(addedQa.member.id)}`, {
      method: 'PATCH',
      headers: csrfHeaders(staff.cookie),
      body: JSON.stringify({emoteKey: 'spin'}),
    });
    assert.equal(patchEmoteRes.status, 200);
    const patchedEmote = (await patchEmoteRes.json()) as {member: TeamMemberDto};
    assert.equal(patchedEmote.member.emoteKey, 'spin');

    // Public list reflects both additions and emote update
    const pubAfterAdd = await fetch(`${baseUrl}/api/v1/team`);
    assert.equal(pubAfterAdd.status, 200);
    const afterAddJson = (await pubAfterAdd.json()) as {members: TeamMemberDto[]};
    assert.equal(afterAddJson.members.length, 6);
    assert.ok(afterAddJson.members.some((m) => m.displayName === 'NewOwner' && m.roleKey === 'owner' && m.emoteKey === 'auto'));
    assert.ok(afterAddJson.members.some((m) => m.displayName === 'QaLeadUpdated' && m.minecraftUsername === 'QaLeadV2' && m.emoteKey === 'spin'));

    // Staff removes added members
    const delOwner = await fetch(`${baseUrl}/api/v1/staff/team/${encodeURIComponent(addedOwner.member.id)}`, {
      method: 'DELETE',
      headers: csrfHeaders(staff.cookie),
    });
    assert.equal(delOwner.status, 200);

    const delQa = await fetch(`${baseUrl}/api/v1/staff/team/${encodeURIComponent(addedQa.member.id)}`, {
      method: 'DELETE',
      headers: csrfHeaders(admin.cookie),
    });
    assert.equal(delQa.status, 200);

    // Deleting again returns 404
    const delAgain = await fetch(`${baseUrl}/api/v1/staff/team/${encodeURIComponent(addedQa.member.id)}`, {
      method: 'DELETE',
      headers: csrfHeaders(admin.cookie),
    });
    assert.equal(delAgain.status, 404);

    // Public list back to 4 seeded members
    const pubFinal = await fetch(`${baseUrl}/api/v1/team`);
    const finalJson = (await pubFinal.json()) as {members: TeamMemberDto[]};
    assert.equal(finalJson.members.length, 4);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
