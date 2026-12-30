import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  DISCORD_EPOCH_MS,
  buildDefaultModerationConfig,
  evaluateLinkProtection,
  evaluateMentionProtection,
  evaluateSpamProtection,
  evaluateWordFilter,
  getDiscordAccountAgeHours,
  resolveEscalationDecision,
  type ModerationFilterRuleDto,
} from '../shared/moderation.ts';
import {createSession, registerWithEmail} from '../server/services/accountRepo.ts';
import {DISCORD_MODERATION_SLASH_COMMANDS, DISCORD_SLASH_COMMANDS} from '../server/services/discordBot.ts';
import {validateAutoRolesAgainstGuild} from '../server/services/moderationDiscord.ts';
import {createModerationCase, getModerationConfig, updateModerationConfig} from '../server/services/moderationRepo.ts';

function makeTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'test-session-secret-moderation-0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: '123456789012345678',
      clientSecret: 'test-client-secret',
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: true,
      botSecret: 'mod-test-bot-secret-xyz',
      botToken: 'mod-test-bot-token-xyz',
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: true,
      botInteractionsConfigured: true,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'noreply@mapleclient.net',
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
      emails: ['owner@mapleclient.net'],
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
    ...overrides,
  };
}

function makeRule(overrides: Partial<ModerationFilterRuleDto>): ModerationFilterRuleDto {
  const now = new Date().toISOString();
  return {
    id: 'r_test',
    guildId: '1569124808476856412',
    category: 'inappropriate_language',
    term: 'ass',
    matchMode: 'word',
    caseSensitive: false,
    normalizeSubstitutions: true,
    normalizeRepeatedChars: true,
    normalizeSpacing: true,
    exceptions: [],
    excludedChannelIds: [],
    excludedRoleIds: [],
    actions: ['delete_message', 'record_warning'],
    severity: 'medium',
    notes: '',
    enabled: true,
    isPredefined: false,
    createdByHandle: 'owner',
    createdAtIso: now,
    updatedAtIso: now,
    ...overrides,
  };
}

function makeSnowflakeAt(timestampMs: number): string {
  const ms = BigInt(Math.floor(timestampMs)) - DISCORD_EPOCH_MS;
  return (ms << 22n).toString();
}

test('existing DISCORD_SLASH_COMMANDS contract remains unchanged', () => {
  assert.deepEqual(
    DISCORD_SLASH_COMMANDS.map((c) => c.name),
    ['link', 'unlink', 'profile', 'rewards', 'verify'],
  );
  assert.ok(DISCORD_MODERATION_SLASH_COMMANDS.some((c) => c.name === 'mod-case'));
  assert.ok(DISCORD_MODERATION_SLASH_COMMANDS.some((c) => c.name === 'report'));
  assert.ok(DISCORD_MODERATION_SLASH_COMMANDS.some((c) => c.name === 'appeal'));
});

test('word filter prevents false positives and catches obfuscation, leetspeak, repeats, spacing, exceptions, and exclusions', () => {
  const rules: ModerationFilterRuleDto[] = [
    makeRule({id: 'r_ass', term: 'ass', matchMode: 'word'}),
    makeRule({id: 'r_spam', term: 'spam', matchMode: 'obfuscated', category: 'spam_expressions'}),
    makeRule({id: 'r_nitro', term: 'free nitro', matchMode: 'obfuscated', category: 'spam_expressions', exceptions: ['free nitro scam warning']}),
    makeRule({id: 'r_fk', term: 'fuck', matchMode: 'obfuscated', excludedChannelIds: ['111111111111111111'], excludedRoleIds: ['222222222222222222']}),
  ];

  // False positives MUST NOT trigger
  assert.equal(evaluateWordFilter({content: 'This is a classic pass for the assassin scrap.', rules}).matched, false);

  // Exception suppresses match
  const exc = evaluateWordFilter({content: 'Watch out for the free nitro scam warning posted earlier.', rules});
  assert.equal(exc.matched, false);
  assert.equal(exc.suppressedByExceptions.length, 1);

  // Leetspeak
  assert.equal(evaluateWordFilter({content: 'stop 5p4m right now', rules}).matched, true);
  assert.equal(evaluateWordFilter({content: 'claim fr33 n1tr0 today', rules}).matched, true);

  // Repeated chars
  assert.equal(evaluateWordFilter({content: 'spaaaam everywhere', rules}).matched, true);

  // Spacing & punctuation obfuscation
  assert.equal(evaluateWordFilter({content: 'dont say f u c k here', rules}).matched, true);
  assert.equal(evaluateWordFilter({content: 'stop s.p.a.m pls', rules}).matched, true);

  // Channel & role exclusions
  assert.equal(evaluateWordFilter({content: 'f u c k', rules, channelId: '111111111111111111'}).matched, false);
  assert.equal(evaluateWordFilter({content: 'f u c k', rules, memberRoleIds: ['222222222222222222']}).matched, false);

  // Global exemption
  const glob = evaluateWordFilter({content: 'spam', rules, globalExemptRoleIds: ['999999999999999999'], memberRoleIds: ['999999999999999999']});
  assert.equal(glob.excluded, true);
  assert.equal(glob.matched, false);
});

test('link, mention, spam, account age, and bounded random escalation evaluators behave accurately', () => {
  const cfg = buildDefaultModerationConfig('1569124808476856412');

  // Link protection
  assert.equal(evaluateLinkProtection({content: 'join https://discord.gg/abc123', config: cfg.links}).kind, 'discord_invite');
  assert.equal(evaluateLinkProtection({content: 'check https://mapleclient.net/store', config: cfg.links}).triggered, false);
  assert.equal(evaluateLinkProtection({content: 'click http://bit.ly/free-gift', config: cfg.links}).kind, 'suspicious_link');
  assert.equal(evaluateLinkProtection({content: 'visit https://user:pass@evil.example', config: cfg.links}).kind, 'suspicious_link');
  assert.equal(
    evaluateLinkProtection({
      content: 'https://discord.gg/abc123',
      config: {...cfg.links, trustedRoleIds: ['333333333333333333']},
      memberRoleIds: ['333333333333333333'],
    }).triggered,
    false,
  );

  // Mention protection
  assert.equal(evaluateMentionProtection({content: 'hey @everyone', config: cfg.mentions}).triggered, true);
  assert.equal(
    evaluateMentionProtection({
      content: '<@123456789012345678> <@123456789012345678> <@123456789012345678> <@123456789012345678>',
      config: cfg.mentions,
    }).triggered,
    true,
  );

  // Spam protection
  const now = Date.now();
  assert.equal(
    evaluateSpamProtection({
      content: 'hello',
      channelId: 'ch1',
      currentContentHash: 'h1',
      nowMs: now,
      recentMessages: [
        {channelId: 'ch1', contentHash: 'h1', timestampMs: now - 1000},
        {channelId: 'ch1', contentHash: 'h1', timestampMs: now - 2000},
        {channelId: 'ch1', contentHash: 'h1', timestampMs: now - 3000},
      ],
      config: cfg.spam,
    }).kind,
    'repeated_message',
  );
  assert.equal(
    evaluateSpamProtection({
      content: 'promo',
      channelId: 'ch3',
      currentContentHash: 'h_promo',
      nowMs: now,
      recentMessages: [
        {channelId: 'ch1', contentHash: 'h_promo', timestampMs: now - 1000},
        {channelId: 'ch2', contentHash: 'h_promo', timestampMs: now - 1500},
      ],
      config: cfg.spam,
    }).kind,
    'cross_channel_duplicate',
  );

  // Account age from Snowflake
  const freshId = makeSnowflakeAt(now - 3 * 3600 * 1000);
  const age = getDiscordAccountAgeHours(freshId, now);
  assert.ok(age !== null && age > 2.9 && age < 3.1);

  // Bounded randomized timeout (100 trials strictly within [5, 15])
  for (let i = 0; i < 100; i += 1) {
    const d = resolveEscalationDecision(
      {
        steps: [
          {
            violationNumber: 1,
            actions: ['timeout'],
            timeoutMinutes: 5,
            randomTimeoutEnabled: true,
            randomTimeoutMinMinutes: 5,
            randomTimeoutMaxMinutes: 15,
            requireStaffReview: false,
            label: 'Random timeout',
          },
        ],
      },
      0,
    );
    assert.ok(d.timeoutMinutes !== null && d.timeoutMinutes >= 5 && d.timeoutMinutes <= 15);
    assert.deepEqual(d.randomRangeUsed, {min: 5, max: 15});
  }
});

test('auto-role validator catches missing roles, managed roles, hierarchy violations, and missing MANAGE_ROLES', async () => {
  const cfg = makeTestConfig();
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/roles')) {
      return new Response(
        JSON.stringify([
          {id: '100000000000000001', name: 'Member', position: 2, permissions: '0', managed: false},
          {id: '100000000000000002', name: 'Admin', position: 10, permissions: '0', managed: false},
          {id: '100000000000000003', name: 'BotManaged', position: 1, permissions: '0', managed: true},
          {id: '100000000000000004', name: 'MapleBot', position: 5, permissions: String(1 << 28), managed: true},
        ]),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.endsWith('/users/@me')) {
      return new Response(JSON.stringify({id: '900000000000000001'}), {status: 200});
    }
    if (url.includes('/members/900000000000000001')) {
      return new Response(JSON.stringify({roles: ['100000000000000004']}), {status: 200});
    }
    return new Response('not found', {status: 404});
  };

  const res = await validateAutoRolesAgainstGuild({
    config: cfg,
    guildId: '1569124808476856412',
    roleIds: ['100000000000000001', '100000000000000002', '100000000000000003', '999999999999999999'],
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, false);
  assert.equal(res.botHasManageRoles, true);
  assert.equal(res.roles.find((r) => r.roleId === '100000000000000001')?.botCanAssign, true);
  assert.equal(res.roles.find((r) => r.roleId === '100000000000000002')?.botCanAssign, false);
  assert.equal(res.roles.find((r) => r.roleId === '100000000000000003')?.botCanAssign, false);
  assert.equal(res.roles.find((r) => r.roleId === '999999999999999999')?.exists, false);
});

test('end-to-end API: RBAC, config audit, filters, bot events, incident button confirmations, idempotency, 429 retry, appeals self-approval block, analytics', async () => {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
  const pubDer = publicKey.export({type: 'spki', format: 'der'});
  const rawPubHex = pubDer.subarray(pubDer.length - 32).toString('hex');

  const discordCalls: Array<{url: string; method: string}> = [];
  let roleAttemptCount = 0;
  const discordFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method || 'GET';
    discordCalls.push({url, method});
    // Simulate 429 retry on first auto-role PUT then 204
    if (url.includes('/roles/444444444444444444') && method === 'PUT') {
      roleAttemptCount += 1;
      if (roleAttemptCount === 1) {
        return new Response(JSON.stringify({retry_after: 0.01}), {
          status: 429,
          headers: {'Retry-After': '0.01'},
        });
      }
      return new Response(null, {status: 204});
    }
    // Simulate 403 error on failing secondary role
    if (url.includes('/roles/555555555555555555') && method === 'PUT') {
      return new Response(JSON.stringify({message: 'Missing Permissions'}), {status: 403});
    }
    if (url.endsWith('/users/@me/channels')) {
      return new Response(JSON.stringify({id: '777777777777777777'}), {status: 200});
    }
    if (url.includes('/messages') && method === 'POST') {
      return new Response(JSON.stringify({id: '888888888888888888', channel_id: '666666666666666666'}), {status: 200});
    }
    return new Response(null, {status: 204});
  };

  const config = makeTestConfig({
    discord: {
      ...makeTestConfig().discord,
      publicKey: rawPubHex,
    },
  });
  const db = await createDatabase(config);
  await runMigrations(db);

  // Seed users: Owner, Moderator (linked to Discord), Regular Player
  const ownerReg = await registerWithEmail(db, {
    email: 'owner@mapleclient.net',
    handle: 'mapleowner',
    password: 'StrongPassword!123',
    staffEmails: ['owner@mapleclient.net'],
  });
  assert.equal(ownerReg.ok, true);
  if (!ownerReg.ok) throw new Error(ownerReg.error);
  const owner = ownerReg.account;
  await db.execute(`UPDATE maple_users SET role = 'admin', email_verified = 1 WHERE id = $1`, [owner.id]);

  const modReg = await registerWithEmail(db, {
    email: 'mod@mapleclient.net',
    handle: 'maplemod',
    password: 'StrongPassword!123',
  });
  assert.equal(modReg.ok, true);
  if (!modReg.ok) throw new Error(modReg.error);
  const mod = modReg.account;
  await db.execute(`UPDATE maple_users SET role = 'moderator', email_verified = 1 WHERE id = $1`, [mod.id]);

  const playerReg = await registerWithEmail(db, {
    email: 'player@mapleclient.net',
    handle: 'regularplayer',
    password: 'StrongPassword!123',
  });
  assert.equal(playerReg.ok, true);
  if (!playerReg.ok) throw new Error(playerReg.error);
  const player = playerReg.account;
  await db.execute(
    `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
     VALUES ($1, $2, $3, 'maplemod_dc', 'Maple Mod', NULL, $4, $4)`,
    ['disc_link_mod_1', mod.id, '300000000000000001', new Date().toISOString()],
  );

  const ownerSess = await createSession(db, owner.id, {userAgent: 'moderation-test', ipAddress: '127.0.0.1'});
  const modSess = await createSession(db, mod.id, {userAgent: 'moderation-test', ipAddress: '127.0.0.1'});
  const playerSess = await createSession(db, player.id, {userAgent: 'moderation-test', ipAddress: '127.0.0.1'});

  const {app} = await createMapleApp({config, db, discordFetch, skipFrontend: true});
  const server = app.listen(0);
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const reqJson = async (
    urlPath: string,
    opts: {method?: string; token?: string; bearer?: string; body?: unknown} = {},
  ) => {
    const headers: Record<string, string> = {'Content-Type': 'application/json'};
    if (opts.token) {
      headers.Cookie = `maple_session=${opts.token}`;
      headers.Origin = 'http://127.0.0.1:3000';
      headers['X-Requested-With'] = 'maple-web';
    }
    if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {status: res.status, data};
  };

  try {
    // 1. Unauthorized & player blocked
    assert.equal((await reqJson('/api/v1/staff/moderation/overview')).status, 401);
    assert.equal((await reqJson('/api/v1/staff/moderation/overview', {token: playerSess.token})).status, 403);
    assert.equal(
      (await reqJson('/api/v1/staff/moderation/permissions', {
        method: 'PUT',
        token: modSess.token,
        body: {matrix: {moderator: []}},
      })).status,
      403,
    );

    // 2. Owner configures mod log channel & auto-role
    const cfgRes = await reqJson('/api/v1/staff/moderation/config', {
      method: 'PUT',
      token: ownerSess.token,
      body: {
        modules: {auto_role: true, mod_logs: true},
        autoRole: {
          defaultRoleId: '444444444444444444',
          secondaryRoleIds: ['555555555555555555'],
          delaySeconds: 0,
        },
        workflows: {modLogChannelId: '666666666666666666'},
      },
    });
    assert.equal(cfgRes.status, 200);

    // Audit log captured config change
    const auditRes = await reqJson('/api/v1/staff/moderation/audit-logs', {token: ownerSess.token});
    assert.equal(auditRes.status, 200);
    assert.ok((auditRes.data.logs as unknown[]).length >= 1);

    // 3. Filter CRUD + Live tester
    const addFilter = await reqJson('/api/v1/staff/moderation/filters', {
      method: 'POST',
      token: ownerSess.token,
      body: {
        category: 'custom_rules',
        term: 'badscamword',
        matchMode: 'obfuscated',
        severity: 'high',
        actions: ['delete_message', 'dm_warning', 'record_warning', 'timeout'],
      },
    });
    assert.equal(addFilter.status, 201);

    const testFilter = await reqJson('/api/v1/staff/moderation/filters/test', {
      method: 'POST',
      token: modSess.token,
      body: {content: 'look at b.a.d.s.c.a.m.w.o.r.d'},
    });
    assert.equal(testFilter.status, 200);
    assert.equal((testFilter.data.result as {matched: boolean}).matched, true);

    // 4. Bot event endpoint requires valid secret
    assert.equal((await reqJson('/api/v1/discord/bot/moderation/events/message', {method: 'POST', body: {}})).status, 401);

    // 5. Bot reports offending message -> creates case + calls Discord delete/DM/embed
    const msgRes = await reqJson('/api/v1/discord/bot/moderation/events/message', {
      method: 'POST',
      bearer: 'mod-test-bot-secret-xyz',
      body: {
        messageId: '911111111111111111',
        channelId: '111111111111111112',
        channelName: 'general',
        memberId: '200000000000000099',
        memberUsername: 'offender',
        content: 'try badscamword now',
      },
    });
    assert.equal(msgRes.status, 200);
    assert.equal(msgRes.data.triggered, true);
    const createdCase = msgRes.data.caseRecord as {id: string; caseCode: string};
    assert.ok(createdCase.caseCode.startsWith('MOD-'));

    // 6. Auto-role join logs success (after 429 retry) and real failure (403)
    const joinRes = await reqJson('/api/v1/discord/bot/moderation/events/member-join', {
      method: 'POST',
      bearer: 'mod-test-bot-secret-xyz',
      body: {
        memberId: makeSnowflakeAt(Date.now() - 2 * 3600 * 1000), // 2h old -> account protection flagged
        memberUsername: 'newcomer',
      },
    });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.data.accountFlagged, true);
    const arResults = joinRes.data.autoRoleResults as Array<{roleId: string; status: string}>;
    assert.equal(arResults.find((r) => r.roleId === '444444444444444444')?.status, 'assigned');
    assert.equal(arResults.find((r) => r.roleId === '555555555555555555')?.status, 'failed');

    // 7. Interactive Discord Incident Button via signed /api/discord/interactions
    const signAndPost = async (interaction: Record<string, unknown>) => {
      const raw = JSON.stringify(interaction);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = crypto.sign(null, Buffer.from(`${ts}${raw}`), privateKey).toString('hex');
      const r = await fetch(`${baseUrl}/api/discord/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': sig,
          'X-Signature-Timestamp': ts,
        },
        body: raw,
      });
      return {status: r.status, data: (await r.json()) as Record<string, unknown>};
    };

    // Unlinked user cannot click moderation button
    const unlinkedBtn = await signAndPost({
      id: 'int_unlinked',
      type: 3,
      guild_id: '1569124808476856412',
      user: {id: '999888777666555444', username: 'random'},
      data: {custom_id: `maple_mod:timeout_5m:${createdCase.id}`},
    });
    assert.equal(unlinkedBtn.status, 200);
    assert.match(JSON.stringify(unlinkedBtn.data), /Permission Denied/);

    // Linked moderator clicking Kick gets confirmation prompt first
    const kickPrompt = await signAndPost({
      id: 'int_kick_prompt',
      type: 3,
      guild_id: '1569124808476856412',
      user: {id: '300000000000000001', username: 'maplemod_dc'},
      data: {custom_id: `maple_mod:kick:${createdCase.id}`},
    });
    assert.match(JSON.stringify(kickPrompt.data), /Confirm Kick/);

    // Confirm kick resolves the case
    const confirmKick = await signAndPost({
      id: 'int_kick_confirm',
      type: 3,
      guild_id: '1569124808476856412',
      user: {id: '300000000000000001', username: 'maplemod_dc'},
      data: {custom_id: `maple_mod:confirm_kick:${createdCase.id}`},
    });
    assert.match(JSON.stringify(confirmKick.data), /RESOLVED/);

    // Duplicate/stale button on closed case is rejected
    const staleBtn = await signAndPost({
      id: 'int_stale',
      type: 3,
      guild_id: '1569124808476856412',
      user: {id: '300000000000000001', username: 'maplemod_dc'},
      data: {custom_id: `maple_mod:timeout_1h:${createdCase.id}`},
    });
    assert.match(JSON.stringify(staleBtn.data), /already resolved/);

    // 8. Appeal self-approval blocked
    const appealCreated = await reqJson('/api/v1/discord/bot/moderation/appeals', {
      method: 'POST',
      bearer: 'mod-test-bot-secret-xyz',
      body: {
        memberDiscordId: '300000000000000001', // same as maplemod's linked Discord
        memberUsername: 'maplemod_dc',
        appealText: 'Testing self-approval safeguard on appeals.',
      },
    });
    assert.equal(appealCreated.status, 201);
    const appealId = (appealCreated.data.appeal as {id: string}).id;
    const modDeniedReview = await reqJson(`/api/v1/staff/moderation/appeals/${appealId}/review`, {
      method: 'POST',
      token: modSess.token,
      body: {status: 'approved'},
    });
    assert.equal(modDeniedReview.status, 403);
    assert.equal(modDeniedReview.data.code, 'PERMISSION_DENIED');

    // Grant mod.review_appeals to moderator to verify SELF_APPROVAL_BLOCKED safeguard explicitly
    const permRes = await reqJson('/api/v1/staff/moderation/permissions', {token: ownerSess.token});
    assert.equal(permRes.status, 200);
    const currentModPerms = ((permRes.data.matrix as Record<string, string[]>).moderator ?? []);
    const grantRes = await reqJson('/api/v1/staff/moderation/permissions', {
      method: 'PUT',
      token: ownerSess.token,
      body: {
        matrix: {
          moderator: [...new Set([...currentModPerms, 'mod.review_appeals'])],
        },
      },
    });
    assert.equal(grantRes.status, 200);

    const selfReview = await reqJson(`/api/v1/staff/moderation/appeals/${appealId}/review`, {
      method: 'POST',
      token: modSess.token,
      body: {status: 'approved'},
    });
    assert.equal(selfReview.status, 403);
    assert.equal(selfReview.data.code, 'SELF_APPROVAL_BLOCKED');

    // 9. Analytics reflects real cases
    const analyticsRes = await reqJson('/api/v1/staff/moderation/analytics?range=30d', {token: ownerSess.token});
    assert.equal(analyticsRes.status, 200);
    const totals = (analyticsRes.data.analytics as {totals: {totalCases: number; kicks: number}}).totals;
    assert.ok(totals.totalCases >= 2);
    assert.ok(totals.kicks >= 1);
  } finally {
    server.close();
    await db.close();
  }
});

test('moderation config and cases persist across database restarts', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-mod-persist-'));
  const dbPath = path.join(tmpDir, 'mod.sqlite');
  try {
    const cfg = makeTestConfig({sqlitePath: dbPath});
    const db1 = await createDatabase(cfg);
    await runMigrations(db1);
    await updateModerationConfig(
      db1,
      '1569124808476856412',
      {modules: {anti_raid: false}, spam: {maxMessagesPerWindow: 12}},
      {userId: 'u1', handle: 'admin'},
    );
    const {caseRecord} = await createModerationCase(db1, {
      guildId: '1569124808476856412',
      memberId: '200000000000000001',
      memberUsername: 'persisted_user',
      category: 'spam',
      source: 'auto',
      actionTaken: 'warning',
      reason: 'Persistence check',
      moderatorHandle: 'Maple Bot (Auto)',
    });
    await db1.close();

    // Reopen fresh DB instance
    const db2 = await createDatabase(cfg);
    await runMigrations(db2);
    const reloaded = await getModerationConfig(db2, '1569124808476856412');
    assert.equal(reloaded.modules.anti_raid, false);
    assert.equal(reloaded.spam.maxMessagesPerWindow, 12);
    const row = await db2.queryOne<{case_code: string}>(
      `SELECT case_code FROM moderation_cases WHERE id = $1`,
      [caseRecord.id],
    );
    assert.equal(row?.case_code, caseRecord.caseCode);
    await db2.close();
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
