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
  buildDiscordAvatarUrl,
  buildDiscordRoleIconUrl,
  computeDiscordRoleStats,
  discordIntColorToHex,
  filterDiscordMembersByRole,
  filterDiscordRoles,
  normalizeUnicodeEmoji,
  parseDiscordMemberSearchQuery,
  parseDiscordRetryAfterSeconds,
  resolveAccessibleRoleColor,
  sortDiscordMemberRolesHierarchy,
  sortDiscordRolesHierarchy,
  validateDiscordMemberRoleAssignmentInput,
  validateDiscordRoleMappingInput,
  type DiscordMemberInspectionDto,
  type DiscordMemberRoleDto,
  type DiscordRoleDto,
} from '../shared/discordRoles.ts';

function makeTestConfig(sqlitePath: string, overrides: Partial<ServerConfig['discord']> = {}): ServerConfig {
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
      clientId: '123456789012345678',
      clientSecret: null,
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: 'test-bot-token',
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
      ...overrides,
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

test('discord role shared helpers preserve colors, icons, hierarchy, and validate manual mappings', () => {
  assert.equal(discordIntColorToHex(0), null);
  assert.equal(discordIntColorToHex(0xef4444), '#EF4444');
  assert.equal(discordIntColorToHex(0x00ff0a), '#00FF0A');
  assert.equal(discordIntColorToHex(-1), null);
  assert.equal(discordIntColorToHex(0x1000000), null);

  assert.equal(
    buildDiscordRoleIconUrl('1569124808476856412', 'abcdef1234567890'),
    'https://cdn.discordapp.com/role-icons/1569124808476856412/abcdef1234567890.png?size=64',
  );
  assert.equal(buildDiscordRoleIconUrl('not-an-id', 'abcdef1234567890'), null);
  assert.equal(buildDiscordRoleIconUrl('1569124808476856412', '../../bad'), null);

  assert.equal(normalizeUnicodeEmoji('👑'), '👑');
  assert.equal(normalizeUnicodeEmoji('  '), null);

  assert.equal(resolveAccessibleRoleColor('#010101', 'dark'), undefined);
  assert.equal(resolveAccessibleRoleColor('#EF4444', 'dark'), '#EF4444');
  assert.equal(resolveAccessibleRoleColor('#FFFFFF', 'light'), undefined);

  const allowed = new Set(['owner', 'partner', 'player']);
  assert.deepEqual(
    validateDiscordRoleMappingInput(
      {
        mappedIdentityRoleId: 'partner',
        mappedPanelRole: null,
        autoSyncEnabled: false,
        notes: 'Partner server reps',
      },
      allowed,
    ),
    {
      ok: true,
      value: {
        mappedIdentityRoleId: 'partner',
        mappedPanelRole: null,
        autoSyncEnabled: false,
        notes: 'Partner server reps',
      },
    },
  );
  assert.equal(
    validateDiscordRoleMappingInput({mappedIdentityRoleId: 'nonexistent'}, allowed).ok,
    false,
  );
  assert.equal(
    validateDiscordRoleMappingInput({mappedPanelRole: 'superadmin'}, allowed).ok,
    false,
  );
  assert.equal(
    validateDiscordRoleMappingInput({notes: 'x'.repeat(241)}, allowed).ok,
    false,
  );

  const base: Omit<DiscordRoleDto, 'discordRoleId' | 'name' | 'position' | 'isEveryone'> = {
    guildId: '1569124808476856412',
    colorInt: 0,
    colorHex: null,
    iconHash: null,
    iconUrl: null,
    unicodeEmoji: null,
    hoist: false,
    managed: false,
    mentionable: false,
    permissionsBitfield: '0',
    memberCount: 1,
    mappedIdentityRoleId: null,
    mappedPanelRole: null,
    autoSyncEnabled: false,
    notes: null,
    missingOnLastSync: false,
    importedAt: '2026-01-01T00:00:00.000Z',
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const sorted = sortDiscordRolesHierarchy([
    {...base, discordRoleId: '1569124808476856412', name: '@everyone', position: 0, isEveryone: true},
    {...base, discordRoleId: '100000000000000001', name: 'Member', position: 1, isEveryone: false},
    {...base, discordRoleId: '100000000000000002', name: 'Partner', position: 5, isEveryone: false, mappedIdentityRoleId: 'partner'},
    {...base, discordRoleId: '100000000000000003', name: 'Founder', position: 20, isEveryone: false, iconUrl: 'https://cdn.discordapp.com/role-icons/100000000000000003/abcdef1234.png?size=64'},
  ]);
  assert.deepEqual(sorted.map((r) => r.name), ['Founder', 'Partner', 'Member', '@everyone']);
  assert.deepEqual(computeDiscordRoleStats(sorted), {
    total: 4,
    withIconOrEmoji: 1,
    mapped: 1,
    unmapped: 3,
    hoisted: 0,
    managed: 0,
    missing: 0,
  });
  assert.equal(filterDiscordRoles(sorted, {filter: 'mapped'}).length, 1);
  assert.equal(filterDiscordRoles(sorted, {filter: 'has_icon'}).length, 1);
  assert.equal(filterDiscordRoles(sorted, {search: 'partner'}).length, 1);
});

test('Discord role import API fetches complete hierarchy, preserves manual mappings, and enforces RBAC', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-discord-roles-test-'));
  const sqlitePath = path.join(tmpDir, 'roles.sqlite');
  const config = makeTestConfig(sqlitePath);
  const db = createDatabase(config);

  const guildId = '1569124808476856412';
  let syncPass = 1;

  const {app} = await createMapleApiApp({
    config,
    db,
    discordFetch: async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith(`/guilds/${guildId}/roles/member-counts`)) {
        return new Response(
          JSON.stringify({
            '200000000000000001': 1,
            '200000000000000002': 3,
            '200000000000000003': syncPass === 1 ? 6 : 9,
            '200000000000000004': 42,
            '200000000000000005': 510,
            '200000000000000006': 120,
            [guildId]: 842,
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith(`/guilds/${guildId}/roles`)) {
        const roles = [
          {id: guildId, name: '@everyone', color: 0, position: 0, hoist: false, managed: false, mentionable: false, permissions: '104324673'},
          {id: '200000000000000006', name: 'Community Notifications', color: 0x64748b, position: 1, hoist: false, managed: false, mentionable: true, permissions: '0'},
          {id: '200000000000000005', name: 'Member', color: 0xf4f4f5, position: 2, hoist: false, managed: false, mentionable: false, permissions: '0'},
          {id: '200000000000000004', name: 'Server Booster', color: 0xf47fff, unicode_emoji: '🚀', position: 4, hoist: true, managed: true, mentionable: false, permissions: '0'},
          {id: '200000000000000003', name: syncPass === 1 ? 'Partner' : 'Verified Partner', color: 0xd946ef, icon: 'partnericonhash12345', position: 6, hoist: true, managed: false, mentionable: false, permissions: '0'},
          {id: '200000000000000002', name: 'Admin', color: 0xef4444, icon: 'adminiconhash987654', position: 10, hoist: true, managed: false, mentionable: false, permissions: '8'},
          {id: '200000000000000001', name: 'Founder', color: 0xe25303, icon: 'foundericonhash11111', position: 20, hoist: true, managed: false, mentionable: false, permissions: '8'},
        ];
        if (syncPass === 1) {
          roles.push({
            id: '200000000000000099',
            name: 'Temporary Event Role',
            color: 0x22c55e,
            position: 3,
            hoist: false,
            managed: false,
            mentionable: false,
            permissions: '0',
          });
        }
        return new Response(JSON.stringify(roles), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      return new Response('', {status: 404});
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as {port: number}).port}`;

  try {
    const createAccount = async (email: string, handle: string, role: string) => {
      const reg = await registerWithEmail(db, {email, handle, password: 'StrongPassword!12345'});
      assert.equal(reg.ok, true);
      if (!reg.ok) throw new Error('Registration failed');
      await db.execute(`UPDATE maple_users SET role = $1 WHERE id = $2`, [role, reg.account.id]);
      const session = await createSession(db, reg.account.id, {userAgent: 'test'});
      return `${SESSION_COOKIE_NAME}=${session.token}`;
    };

    const adminCookie = await createAccount('admin@mapleclient.net', 'dr_admin', 'admin');
    const staffCookie = await createAccount('staff@mapleclient.net', 'dr_staff', 'staff');
    const playerCookie = await createAccount('player@example.com', 'dr_player', 'player');

    const csrfHeaders = (cookie?: string) => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'maple-web',
      ...(cookie ? {Cookie: cookie} : {}),
    });

    // Verify Founder migration + tekaitu IGN on /api/v1/team
    const teamRes = await fetch(`${baseUrl}/api/v1/team`);
    assert.equal(teamRes.status, 200);
    const teamJson = (await teamRes.json()) as {
      members: Array<{id: string; roleKey: string; minecraftUsername: string; minecraftUuid: string | null; title: string | null}>;
    };
    const tekaitu = teamJson.members.find((m) => m.id === 'seed-tekaitu');
    assert.ok(tekaitu);
    assert.equal(tekaitu.roleKey, 'founder');
    assert.equal(tekaitu.minecraftUsername, 'tekaitu');
    assert.equal(tekaitu.minecraftUuid, '2ec47f1cd09c40d9a4f042a00cc34a96');
    assert.equal(tekaitu.title, 'Founder');

    // RBAC checks
    assert.equal((await fetch(`${baseUrl}/api/v1/staff/roles/discord`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord`, {headers: {Cookie: playerCookie}})).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord`, {headers: {Cookie: staffCookie}})).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/import`, {method: 'POST', headers: csrfHeaders(staffCookie)})).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/import`, {method: 'POST', headers: {'Content-Type': 'application/json', Cookie: adminCookie}})).status,
      403,
    );

    // First import: retrieves all 8 roles including Partner and every role below it
    const imp1Res = await fetch(`${baseUrl}/api/v1/staff/roles/discord/import`, {
      method: 'POST',
      headers: csrfHeaders(adminCookie),
    });
    assert.equal(imp1Res.status, 200);
    const imp1 = (await imp1Res.json()) as {
      importedCount: number;
      iconsFound: number;
      unicodeEmojiCount: number;
      memberCountSource: string;
      roles: DiscordRoleDto[];
    };
    assert.equal(imp1.importedCount, 8);
    assert.equal(imp1.iconsFound, 3);
    assert.equal(imp1.unicodeEmojiCount, 1);
    assert.equal(imp1.memberCountSource, 'role_member_counts');
    assert.deepEqual(
      imp1.roles.map((r) => r.name),
      ['Founder', 'Admin', 'Partner', 'Server Booster', 'Temporary Event Role', 'Member', 'Community Notifications', '@everyone'],
    );
    // Zero automatic permission grants on import
    for (const r of imp1.roles) {
      assert.equal(r.mappedIdentityRoleId, null);
      assert.equal(r.mappedPanelRole, null);
      assert.equal(r.autoSyncEnabled, false);
    }
    const partnerRole = imp1.roles.find((r) => r.name === 'Partner')!;
    assert.equal(partnerRole.colorHex, '#D946EF');
    assert.equal(partnerRole.memberCount, 6);
    assert.equal(
      partnerRole.iconUrl,
      'https://cdn.discordapp.com/role-icons/200000000000000003/partnericonhash12345.png?size=64',
    );
    const boosterRole = imp1.roles.find((r) => r.name === 'Server Booster')!;
    assert.equal(boosterRole.unicodeEmoji, '🚀');
    assert.equal(boosterRole.managed, true);

    // Manual mapping validation rejects bad IDs and unknown Maple roles
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/bad-id`, {
        method: 'PATCH',
        headers: csrfHeaders(adminCookie),
        body: JSON.stringify({mappedIdentityRoleId: 'partner'}),
      })).status,
      400,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/200000000000000003`, {
        method: 'PATCH',
        headers: csrfHeaders(adminCookie),
        body: JSON.stringify({mappedIdentityRoleId: 'does_not_exist'}),
      })).status,
      400,
    );

    // Admin manually maps Partner -> partner identity role
    const patchRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/200000000000000003`, {
      method: 'PATCH',
      headers: csrfHeaders(adminCookie),
      body: JSON.stringify({
        mappedIdentityRoleId: 'partner',
        mappedPanelRole: null,
        autoSyncEnabled: false,
        notes: 'Official partners',
      }),
    });
    assert.equal(patchRes.status, 200);

    // Second sync: renames Partner -> Verified Partner, updates count 6 -> 9, removes Event Role
    syncPass = 2;
    const imp2Res = await fetch(`${baseUrl}/api/v1/staff/roles/discord/import`, {
      method: 'POST',
      headers: csrfHeaders(adminCookie),
    });
    assert.equal(imp2Res.status, 200);
    const imp2 = (await imp2Res.json()) as {
      importedCount: number;
      updatedCount: number;
      missingCount: number;
      roles: DiscordRoleDto[];
    };
    assert.equal(imp2.importedCount, 0);
    assert.equal(imp2.updatedCount, 7);
    assert.equal(imp2.missingCount, 1);

    const verifiedPartner = imp2.roles.find((r) => r.discordRoleId === '200000000000000003')!;
    assert.equal(verifiedPartner.name, 'Verified Partner');
    assert.equal(verifiedPartner.memberCount, 9);
    // Manual mapping MUST be preserved across re-syncs
    assert.equal(verifiedPartner.mappedIdentityRoleId, 'partner');
    assert.equal(verifiedPartner.notes, 'Official partners');

    const missingRole = imp2.roles.find((r) => r.discordRoleId === '200000000000000099')!;
    assert.equal(missingRole.missingOnLastSync, true);

    // Admin deletes stale role
    const delRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/200000000000000099`, {
      method: 'DELETE',
      headers: csrfHeaders(adminCookie),
    });
    assert.equal(delRes.status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/200000000000000099`, {
        method: 'DELETE',
        headers: csrfHeaders(adminCookie),
      })).status,
      404,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('discord member inspection shared helpers validate avatars, queries, role sorting, retry-after, and assignments', () => {
  assert.equal(
    buildDiscordAvatarUrl('300000000000000001', 'abcdef1234567890', 128),
    'https://cdn.discordapp.com/avatars/300000000000000001/abcdef1234567890.png?size=128',
  );
  assert.equal(
    buildDiscordAvatarUrl('300000000000000001', 'a_abcdef1234567890', 64),
    'https://cdn.discordapp.com/avatars/300000000000000001/a_abcdef1234567890.gif?size=64',
  );
  assert.equal(
    buildDiscordAvatarUrl('300000000000000001', '../../traversal'),
    `https://cdn.discordapp.com/embed/avatars/${Number((BigInt('300000000000000001') >> 22n) % 6n)}.png`,
  );
  assert.equal(
    buildDiscordAvatarUrl('not-a-snowflake', null),
    'https://cdn.discordapp.com/embed/avatars/0.png',
  );

  assert.deepEqual(parseDiscordMemberSearchQuery(''), {query: '', mode: 'linked'});
  assert.deepEqual(parseDiscordMemberSearchQuery('  300000000000000001  '), {
    query: '300000000000000001',
    mode: 'id',
  });
  assert.deepEqual(parseDiscordMemberSearchQuery('@MapleFan'), {
    query: 'MapleFan',
    mode: 'username',
  });

  const baseRole: Omit<DiscordMemberRoleDto, 'discordRoleId' | 'name' | 'position' | 'isEveryone' | 'imported'> = {
    colorHex: '#E25303',
    iconUrl: null,
    unicodeEmoji: null,
    hoist: true,
    managed: false,
    mappedIdentityRoleId: null,
    mappedPanelRole: null,
  };
  const sortedMemberRoles = sortDiscordMemberRolesHierarchy([
    {...baseRole, discordRoleId: '1569124808476856412', name: '@everyone', position: 0, isEveryone: true, imported: true},
    {...baseRole, discordRoleId: '900000000000000001', name: 'Unimported Role', position: -1, isEveryone: false, imported: false},
    {...baseRole, discordRoleId: '200000000000000005', name: 'Member', position: 2, isEveryone: false, imported: true},
    {...baseRole, discordRoleId: '200000000000000003', name: 'Partner', position: 6, isEveryone: false, imported: true},
  ]);
  assert.deepEqual(
    sortedMemberRoles.map((r) => r.name),
    ['Partner', 'Member', 'Unimported Role', '@everyone'],
  );

  const members: DiscordMemberInspectionDto[] = [
    {
      discordUserId: '300000000000000001',
      username: 'alice',
      globalName: 'Alice',
      nickname: null,
      displayName: 'Alice',
      avatarHash: null,
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
      isBot: false,
      joinedAt: null,
      roleIds: ['200000000000000003'],
      roles: [sortedMemberRoles[0]],
      missingRoleIds: [],
      liveInspection: true,
      linkedAccount: null,
    },
  ];
  assert.equal(filterDiscordMembersByRole(members, '200000000000000003').length, 1);
  assert.equal(filterDiscordMembersByRole(members, '200000000000000005').length, 0);

  assert.equal(parseDiscordRetryAfterSeconds(new Headers({'retry-after': '12.2'})), 13);
  assert.equal(parseDiscordRetryAfterSeconds(new Headers({'x-ratelimit-reset-after': '99'})), 60);
  assert.equal(parseDiscordRetryAfterSeconds(new Headers()), 2);

  const allowed = new Set(['owner', 'partner', 'player']);
  assert.deepEqual(
    validateDiscordMemberRoleAssignmentInput(
      {
        panelRole: 'moderator',
        primaryIdentityRoleId: 'partner',
        selectedDiscordRoleId: '200000000000000003',
        reason: 'Approved by team',
      },
      allowed,
    ),
    {
      ok: true,
      value: {
        panelRole: 'moderator',
        primaryIdentityRoleId: 'partner',
        selectedDiscordRoleId: '200000000000000003',
        reason: 'Approved by team',
      },
    },
  );
  assert.equal(
    validateDiscordMemberRoleAssignmentInput({panelRole: 'superadmin'}, allowed).ok,
    false,
  );
  assert.equal(
    validateDiscordMemberRoleAssignmentInput(
      {panelRole: 'staff', primaryIdentityRoleId: 'invalid_role'},
      allowed,
    ).ok,
    false,
  );
  assert.equal(
    validateDiscordMemberRoleAssignmentInput(
      {panelRole: 'staff', selectedDiscordRoleId: 'bad-id'},
      allowed,
    ).ok,
    false,
  );
});

test('Discord member inspection API handles ID lookup, username search, 403/429 errors, permission independence, and audited admin assignment', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-discord-members-test-'));
  const sqlitePath = path.join(tmpDir, 'members.sqlite');
  const secretToken = 'SUPER_SECRET_BOT_TOKEN_SHOULD_NEVER_LEAK';
  const config = makeTestConfig(sqlitePath, {botToken: secretToken});
  const db = createDatabase(config);

  const guildId = '1569124808476856412';
  const linkedDiscordId = '300000000000000010';
  const unlinkedDiscordId = '300000000000000099';
  const rateLimitedId = '300000000000000429';
  const retryOnceId = '300000000000000428';
  const forbiddenId = '300000000000000403';
  let retryOnceCount = 0;
  let usernameSearchMode: 'ok' | '403' | '429' = 'ok';

  const {app} = await createMapleApiApp({
    config,
    db,
    discordFetch: async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith(`/guilds/${guildId}/roles/member-counts`)) {
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (urlStr.endsWith(`/guilds/${guildId}/roles`)) {
        return new Response(
          JSON.stringify([
            {id: guildId, name: '@everyone', color: 0, position: 0, hoist: false, managed: false, mentionable: false, permissions: '0'},
            {id: '200000000000000005', name: 'Member', color: 0xf4f4f5, position: 2, hoist: false, managed: false, mentionable: false, permissions: '0'},
            {id: '200000000000000003', name: 'Partner', color: 0xd946ef, icon: 'partnericonhash12345', position: 6, hoist: true, managed: false, mentionable: false, permissions: '0'},
            {id: '200000000000000001', name: 'Owner', color: 0xe25303, unicode_emoji: '👑', position: 20, hoist: true, managed: false, mentionable: false, permissions: '8'},
          ]),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith(`/guilds/${guildId}/members/${linkedDiscordId}`)) {
        return new Response(
          JSON.stringify({
            user: {id: linkedDiscordId, username: 'partnerplayer', global_name: 'Partner Player', avatar: 'avahash123456789'},
            nick: 'MaplePartner',
            roles: ['200000000000000003', '200000000000000005', '999000000000000001'],
            joined_at: '2026-01-10T00:00:00.000Z',
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith(`/guilds/${guildId}/members/${unlinkedDiscordId}`)) {
        return new Response(
          JSON.stringify({
            user: {id: unlinkedDiscordId, username: 'discordowner', global_name: 'Discord Owner', avatar: null},
            roles: ['200000000000000001'],
            joined_at: '2026-01-01T00:00:00.000Z',
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith(`/guilds/${guildId}/members/${rateLimitedId}`)) {
        return new Response(JSON.stringify({message: 'rate limited'}), {
          status: 429,
          headers: {'Content-Type': 'application/json', 'Retry-After': '15'},
        });
      }
      if (urlStr.endsWith(`/guilds/${guildId}/members/${retryOnceId}`)) {
        retryOnceCount += 1;
        if (retryOnceCount === 1) {
          return new Response(JSON.stringify({message: 'rate limited'}), {
            status: 429,
            headers: {'Content-Type': 'application/json', 'Retry-After': '0.1'},
          });
        }
        return new Response(
          JSON.stringify({
            user: {id: retryOnceId, username: 'retrieduser', global_name: 'Retried User', avatar: null},
            roles: ['200000000000000005'],
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (urlStr.endsWith(`/guilds/${guildId}/members/${forbiddenId}`)) {
        return new Response(JSON.stringify({message: 'unauthorized'}), {
          status: 401,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (urlStr.includes(`/guilds/${guildId}/members/search?`)) {
        if (usernameSearchMode === '403') {
          return new Response(JSON.stringify({message: 'Missing Access'}), {
            status: 403,
            headers: {'Content-Type': 'application/json'},
          });
        }
        if (usernameSearchMode === '429') {
          return new Response(JSON.stringify({message: 'rate limited'}), {
            status: 429,
            headers: {'Content-Type': 'application/json', 'Retry-After': '10'},
          });
        }
        return new Response(
          JSON.stringify([
            {
              user: {id: linkedDiscordId, username: 'partnerplayer', global_name: 'Partner Player', avatar: 'avahash123456789'},
              roles: ['200000000000000003', '200000000000000005'],
            },
            {
              user: {id: unlinkedDiscordId, username: 'discordowner', global_name: 'Discord Owner', avatar: null},
              roles: ['200000000000000001'],
            },
          ]),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response('', {status: 404});
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as {port: number}).port}`;

  try {
    const createAccount = async (email: string, handle: string, role: string) => {
      const reg = await registerWithEmail(db, {email, handle, password: 'StrongPassword!12345'});
      assert.equal(reg.ok, true);
      if (!reg.ok) throw new Error('Registration failed');
      await db.execute(`UPDATE maple_users SET role = $1 WHERE id = $2`, [role, reg.account.id]);
      const session = await createSession(db, reg.account.id, {userAgent: 'test'});
      return {id: reg.account.id, cookie: `${SESSION_COOKIE_NAME}=${session.token}`};
    };

    const admin = await createAccount('admin@mapleclient.net', 'dm_admin', 'admin');
    const staff = await createAccount('staff@mapleclient.net', 'dm_staff', 'staff');
    const player = await createAccount('target@example.com', 'dm_target', 'player');
    const nowIso = new Date().toISOString();

    await db.execute(
      `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6, $6)`,
      ['dlink_test_1', player.id, linkedDiscordId, 'partnerplayer', 'Partner Player', nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'classic', 1, $7, $7)`,
      [
        'mlink_test_1',
        player.id,
        'ms-sub-1',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'PartnerMC',
        'https://crafatar.com/skins/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        nowIso,
      ],
    );

    const csrfHeaders = (cookie: string) => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'maple-web',
      Cookie: cookie,
    });

    // Import full role hierarchy first
    const impRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/import`, {
      method: 'POST',
      headers: csrfHeaders(admin.cookie),
    });
    assert.equal(impRes.status, 200);

    // Auth / RBAC checks on member inspection routes
    assert.equal((await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/search`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/search`, {headers: {Cookie: player.cookie}})).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}`, {headers: {Cookie: staff.cookie}})).status,
      200,
    );

    // ID lookup resolves complete role list with icons, colors, unimported stub, and linked Maple account
    const idLookupRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}`, {
      headers: {Cookie: staff.cookie},
    });
    assert.equal(idLookupRes.status, 200);
    const idLookupText = await idLookupRes.text();
    assert.equal(idLookupText.includes(secretToken), false);
    const idLookup = JSON.parse(idLookupText) as {
      member: DiscordMemberInspectionDto;
    };
    assert.equal(idLookup.member.displayName, 'MaplePartner');
    assert.equal(
      idLookup.member.avatarUrl,
      `https://cdn.discordapp.com/avatars/${linkedDiscordId}/avahash123456789.png?size=128`,
    );
    assert.deepEqual(
      idLookup.member.roles.map((r) => r.name),
      ['Partner', 'Member', 'Unimported Role', '@everyone'],
    );
    assert.equal(idLookup.member.roles[0].iconUrl, 'https://cdn.discordapp.com/role-icons/200000000000000003/partnericonhash12345.png?size=64');
    assert.equal(idLookup.member.roles[0].colorHex, '#D946EF');
    assert.deepEqual(idLookup.member.missingRoleIds, ['999000000000000001']);
    assert.equal(idLookup.member.linkedAccount?.handle, 'dm_target');
    // Permission independence: inspecting a member MUST NOT change their Maple role!
    assert.equal(idLookup.member.linkedAccount?.panelRole, 'player');

    // Search by exact ID with role filter
    const idFilterHit = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/search?q=${linkedDiscordId}&roleId=200000000000000003`,
      {headers: {Cookie: staff.cookie}},
    );
    assert.equal(idFilterHit.status, 200);
    assert.equal(((await idFilterHit.json()) as {members: unknown[]}).members.length, 1);

    const idFilterMiss = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/search?q=${linkedDiscordId}&roleId=200000000000000001`,
      {headers: {Cookie: staff.cookie}},
    );
    assert.equal(idFilterMiss.status, 200);
    assert.equal(((await idFilterMiss.json()) as {members: unknown[]}).members.length, 0);

    // Search by username + filter by Partner role
    const searchRes = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/search?q=p&roleId=200000000000000003`,
      {headers: {Cookie: staff.cookie}},
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as {
      source: string;
      members: DiscordMemberInspectionDto[];
    };
    assert.equal(searchJson.source, 'discord_member_search');
    assert.equal(searchJson.members.length, 1);
    assert.equal(searchJson.members[0].username, 'partnerplayer');

    // Graceful 403 fallback when Server Members Intent is absent
    usernameSearchMode = '403';
    const fallbackRes = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/search?q=partner`,
      {headers: {Cookie: staff.cookie}},
    );
    assert.equal(fallbackRes.status, 200);
    const fallbackJson = (await fallbackRes.json()) as {
      source: string;
      notice: string | null;
      members: DiscordMemberInspectionDto[];
    };
    assert.equal(fallbackJson.source, 'linked_accounts');
    assert.ok(fallbackJson.notice?.includes('Server Members Intent'));
    assert.equal(fallbackJson.members.length, 1);
    assert.equal(fallbackJson.members[0].liveInspection, false);

    // 429 rate-limit handling (short retry-once succeeds, long wait returns 429 + Retry-After)
    const retryRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${retryOnceId}`, {
      headers: {Cookie: staff.cookie},
    });
    assert.equal(retryRes.status, 200);
    assert.equal(retryOnceCount, 2);

    const rlRes = await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${rateLimitedId}`, {
      headers: {Cookie: staff.cookie},
    });
    assert.equal(rlRes.status, 429);
    assert.equal(rlRes.headers.get('retry-after'), '15');

    // 401 from Discord surfaces cleanly without leaking bot token
    const err401Res = await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${forbiddenId}`, {
      headers: {Cookie: staff.cookie},
    });
    assert.equal(err401Res.status, 502);
    assert.equal((await err401Res.text()).includes(secretToken), false);

    // Non-admin staff & missing CSRF cannot assign or remove Maple roles
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}/assign-role`, {
        method: 'POST',
        headers: csrfHeaders(staff.cookie),
        body: JSON.stringify({panelRole: 'moderator'}),
      })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}/assign-role`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Cookie: admin.cookie},
        body: JSON.stringify({panelRole: 'moderator'}),
      })).status,
      403,
    );

    // Unlinked Discord member returns 404 (never creates fake accounts or auto-grants)
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/staff/roles/discord/members/${unlinkedDiscordId}/assign-role`, {
        method: 'POST',
        headers: csrfHeaders(admin.cookie),
        body: JSON.stringify({panelRole: 'staff'}),
      })).status,
      404,
    );

    // Admin explicitly assigns Maple website role + verified identity role -> logs to admin_audit_logs
    const assignRes = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}/assign-role`,
      {
        method: 'POST',
        headers: csrfHeaders(admin.cookie),
        body: JSON.stringify({
          panelRole: 'moderator',
          primaryIdentityRoleId: 'partner',
          selectedDiscordRoleId: '200000000000000003',
          reason: 'Manual verification',
        }),
      },
    );
    assert.equal(assignRes.status, 200);
    const assignJson = (await assignRes.json()) as {
      linkedAccount: {panelRole: string; primaryIdentityRoleId: string};
      identityRoleUpdated: boolean;
      auditLogId: string;
    };
    assert.equal(assignJson.linkedAccount.panelRole, 'moderator');
    assert.equal(assignJson.linkedAccount.primaryIdentityRoleId, 'partner');
    assert.equal(assignJson.identityRoleUpdated, true);

    const assignLog = await db.queryOne<{action_type: string; target_user_id: string; reason: string}>(
      `SELECT action_type, target_user_id, reason FROM admin_audit_logs WHERE id = $1`,
      [assignJson.auditLogId],
    );
    assert.equal(assignLog?.action_type, 'discord_assign_maple_role');
    assert.equal(assignLog?.target_user_id, player.id);
    assert.ok(assignLog?.reason.includes('player -> moderator'));
    assert.ok(assignLog?.reason.includes('discord_role=Partner'));

    // Admin removes elevated Maple staff panel role -> resets to player & writes audit log
    const removeRes = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/${linkedDiscordId}/panel-role`,
      {
        method: 'DELETE',
        headers: csrfHeaders(admin.cookie),
        body: JSON.stringify({reason: 'Stepped down'}),
      },
    );
    assert.equal(removeRes.status, 200);
    const removeJson = (await removeRes.json()) as {
      linkedAccount: {panelRole: string; primaryIdentityRoleId: string};
      auditLogId: string;
    };
    assert.equal(removeJson.linkedAccount.panelRole, 'player');
    // Existing Maple identity role remains intact when removing panel role
    assert.equal(removeJson.linkedAccount.primaryIdentityRoleId, 'partner');

    const removeLog = await db.queryOne<{action_type: string; reason: string}>(
      `SELECT action_type, reason FROM admin_audit_logs WHERE id = $1`,
      [removeJson.auditLogId],
    );
    assert.equal(removeLog?.action_type, 'discord_remove_maple_role');
    assert.ok(removeLog?.reason.includes('moderator -> player'));

    // Verify self-demotion is blocked
    await db.execute(
      `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6, $6)`,
      ['dlink_admin_self', admin.id, '300000000000000777', 'adminself', 'Admin Self', nowIso],
    );
    const selfDemoteRes = await fetch(
      `${baseUrl}/api/v1/staff/roles/discord/members/300000000000000777/panel-role`,
      {method: 'DELETE', headers: csrfHeaders(admin.cookie)},
    );
    assert.equal(selfDemoteRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
