import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations, SEEDED_AGENT_PFP_ICONS} from '../server/db/migrations.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {
  computeEscalationForReason,
  generateRandomPunishmentCode,
  validateEvidenceInput,
  validateMaxOffensePolicy,
} from '../server/services/punishmentsRepo.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildPunishmentTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'punishment-test-session-secret-0123456789abcdef0123456789abcdef',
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
      clientId: null,
      clientSecret: null,
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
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
      emails: ['supportadmin@mapleclient.net'],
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
}

async function apiFetch(
  baseUrl: string,
  jar: CookieJar | null,
  urlPath: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...init,
    headers,
    redirect: 'manual',
  });
  if (jar) jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  return {status: res.status, headers: res.headers, text, json};
}

test('Pure logic: ABC1234 code generator, offense escalation ladder & 5-type evidence validation', () => {
  for (let i = 0; i < 100; i += 1) {
    const code = generateRandomPunishmentCode();
    assert.match(code, /^[A-Z]{3}[0-9]{4}$/, `Code ${code} must match ABC1234`);
  }

  const steps = [
    {offenseNumber: 1, punishmentType: 'warning' as const, durationMinutes: null, label: 'Warning'},
    {offenseNumber: 2, punishmentType: 'mute' as const, durationMinutes: 60, label: '1h Mute'},
    {offenseNumber: 3, punishmentType: 'mute' as const, durationMinutes: 1440, label: '24h Mute'},
    {offenseNumber: 4, punishmentType: 'temp_ban' as const, durationMinutes: 10080, label: '7d Ban'},
    {offenseNumber: 5, punishmentType: 'perm_ban' as const, durationMinutes: null, label: 'Permanent Ban'},
  ];

  // Prior = 0 -> offense #1 -> warning
  const first = computeEscalationForReason(steps, 0);
  assert.equal(first.nextOffenseNumber, 1);
  assert.equal(first.recommendedPunishmentType, 'warning');

  // Prior = 4 -> offense #5 -> escalates to permanent ban
  const fifth = computeEscalationForReason(steps, 4);
  assert.equal(fifth.nextOffenseNumber, 5);
  assert.equal(fifth.recommendedPunishmentType, 'perm_ban');
  assert.equal(fifth.recommendedLabel, 'Permanent Ban');

  // Prior = 9 -> capped at highest step (Permanent Ban)
  const tenth = computeEscalationForReason(steps, 9);
  assert.equal(tenth.nextOffenseNumber, 10);
  assert.equal(tenth.recommendedPunishmentType, 'perm_ban');

  // Evidence validation across file, image, text, video (binary + URL), and link
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const imgOk = validateEvidenceInput({
    evidenceType: 'image',
    title: 'Screenshot',
    originalName: 'proof.png',
    contentBase64: pngBuf.toString('base64'),
  });
  assert.equal(imgOk.ok, true);
  if (imgOk.ok) assert.equal(imgOk.value.mimeType, 'image/png');

  const spoofedImg = validateEvidenceInput({
    evidenceType: 'image',
    originalName: 'fake.png',
    contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
  });
  assert.equal(spoofedImg.ok, false);

  const mp4Buf = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypisom', 'ascii'),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
  ]);
  const vidBinOk = validateEvidenceInput({
    evidenceType: 'video',
    originalName: 'clip.mp4',
    contentBase64: mp4Buf.toString('base64'),
  });
  assert.equal(vidBinOk.ok, true);
  if (vidBinOk.ok) assert.equal(vidBinOk.value.mimeType, 'video/mp4');

  const spoofedVid = validateEvidenceInput({
    evidenceType: 'video',
    originalName: 'fake.mp4',
    contentBase64: Buffer.from('not-a-video').toString('base64'),
  });
  assert.equal(spoofedVid.ok, false);

  const fileHtmlMasked = validateEvidenceInput({
    evidenceType: 'file',
    originalName: 'payload.html',
    mimeType: 'text/html',
    contentBase64: Buffer.from('<html>hi</html>').toString('base64'),
  });
  assert.equal(fileHtmlMasked.ok, true);
  if (fileHtmlMasked.ok) {
    assert.equal(fileHtmlMasked.value.mimeType, 'application/octet-stream');
  }

  const textOk = validateEvidenceInput({evidenceType: 'text', note: 'Chat transcript snippet'});
  assert.equal(textOk.ok, true);

  const linkOk = validateEvidenceInput({evidenceType: 'link', url: 'https://mapleclient.net/proof/1'});
  assert.equal(linkOk.ok, true);
});

test('Punishment creation form, 4 platforms search, admin reason escalation (4->5 offenses), 5 evidence types & all 6 agent PFPs', async () => {
  const cfg = buildPunishmentTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const agentJar = new CookieJar();
      const customerJar = new CookieJar();

      // 1. Seed admin, regular staff agent, and target customer (verified Microsoft UUIDs)
      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'RootAdmin',
        email: 'supportadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const agentUser = await createVerifiedMicrosoftUser(db, {
        handle: 'ModAgent',
        email: 'modagent@example.com',
        role: 'staff',
      });
      agentJar.capture(new Response(null, {headers: {'set-cookie': agentUser.cookieHeader!}}));
      const agentUserId = agentUser.userId;

      // Join support team
      const addAgentRes = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'modagent@example.com',
          roleSlug: 'support_agent',
          teamId: null,
          availability: 'online',
        }),
      });
      assert.equal(addAgentRes.status, 200);

      const custUser = await createVerifiedMicrosoftUser(db, {
        handle: 'TargetPlayer',
        email: 'targetplayer@example.com',
        role: 'player',
        discordUserId: '123450987654321098',
        discordUsername: 'target_dc_tag',
        minecraftUuid: 'aaaaaaaabbbb4ccc8dddeeeeeeeeeeee',
        minecraftUsername: 'TargetMcIgn',
        microsoftSubject: 'msa_p_test',
      });
      customerJar.capture(new Response(null, {headers: {'set-cookie': custUser.cookieHeader!}}));
      const custUserId = custUser.userId;
      const nowIso = new Date().toISOString();

      // 2. Verify resolve-target searches cleanly across all 3 platforms (plus legacy alias normalization)
      for (const [platform, query] of [
        ['discord', '123450987654321098'],
        ['account', 'TargetMcIgn'],
        ['account', 'targetplayer@example.com'],
        ['client', 'TargetMcIgn'],
        ['website', 'targetplayer@example.com'],
        ['support', 'targetplayer@example.com'],
      ] as const) {
        const res = await apiFetch(
          base,
          agentJar,
          `/api/v1/staff/punishments/resolve-target?platform=${platform}&q=${encodeURIComponent(query)}`,
        );
        assert.equal(res.status, 200);
        const candidates = res.json.candidates as {userId: string; discordId: string; minecraftUuid: string}[];
        assert.ok(candidates.length >= 1, `Expected candidate for ${platform} (${query})`);
        assert.equal(candidates[0].userId, custUserId);
      }

      // 3. Only Admin can create/edit/delete punishment reasons; regular staff receives 403
      const nonAdminAttempt = await apiFetch(base, agentJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          label: 'Unauthorized Reason',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(nonAdminAttempt.status, 403);

      // Verify permanent support blacklist & disallowed platform types are rejected
      const permSupportAttempt = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          label: 'Illegal Permanent Support Blacklist',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: null, label: 'Perm'},
          ],
        }),
      });
      assert.equal(permSupportAttempt.status, 400);

      for (const [badPlatform, badType] of [
        ['discord', 'kick'],
        ['account', 'chat_block'],
        ['account', 'mute'],
        ['account', 'blacklist'],
        ['support', 'warning'],
      ] as const) {
        const badTypeAttempt = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
          method: 'POST',
          body: JSON.stringify({
            platform: badPlatform,
            label: `Disallowed ${badType} on ${badPlatform}`,
            escalationSteps: [
              {offenseNumber: 1, punishmentType: badType, durationMinutes: badType === 'mute' ? 60 : null, label: 'Bad'},
            ],
          }),
        });
        assert.equal(badTypeAttempt.status, 400, `Expected ${badType} to be rejected on ${badPlatform}`);
      }

      const createReasonRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          label: 'Ticket Spam / False Reports',
          description: 'Repeated abusive or spam support tickets.',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: 60, label: '1h Support Blacklist'},
            {offenseNumber: 2, punishmentType: 'blacklist', durationMinutes: 1440, label: '24h Support Blacklist'},
            {offenseNumber: 3, punishmentType: 'blacklist', durationMinutes: 10080, label: '7d Support Blacklist'},
            {offenseNumber: 4, punishmentType: 'blacklist', durationMinutes: 43200, label: '30d Support Blacklist'},
            {offenseNumber: 5, punishmentType: 'blacklist', durationMinutes: 129600, label: '90d Support Blacklist'},
          ],
        }),
      });
      assert.equal(createReasonRes.status, 201);
      const customReasonId = (createReasonRes.json.reason as {id: string}).id;

      // Neither moderators nor admins can issue punishments without selecting a valid platform reasonId
      const noReasonModAttempt = await apiFetch(base, agentJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          targetEmail: 'targetplayer@example.com',
          punishmentType: 'blacklist',
          durationMinutes: 60,
          reasonText: 'Trying to pick type manually',
        }),
      });
      assert.equal(noReasonModAttempt.status, 400);

      const noReasonAdminAttempt = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'account',
          targetEmail: 'targetplayer@example.com',
          punishmentType: 'block',
          useEscalation: false,
          reasonText: 'Admin trying to bypass reason rule',
        }),
      });
      assert.equal(noReasonAdminAttempt.status, 400);

      // Cross-platform reason mismatch is rejected server-side
      const crossPlatformAttempt = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'account',
          targetEmail: 'targetplayer@example.com',
          reasonId: 'pr_discord_spam',
          reasonText: 'Trying to apply Discord reason on Maple Account',
        }),
      });
      assert.equal(crossPlatformAttempt.status, 400);

      // 4. Issue 4 offenses for the same reason -> 5th offense auto-escalates to 90d temporary blacklist!
      // Verify server ignores moderator-supplied punishmentType/durationMinutes overrides too.
      const issuedTypes: {
        code: string;
        offenseNumber: number;
        punishmentType: string;
        durationMinutes: number | null;
        id: string;
      }[] = [];
      for (let idx = 0; idx < 5; idx += 1) {
        const previewRes = await apiFetch(
          base,
          agentJar,
          `/api/v1/staff/punishments/escalation-preview?reasonId=${encodeURIComponent(customReasonId)}&targetUserId=${encodeURIComponent(custUserId)}&targetEmail=${encodeURIComponent('targetplayer@example.com')}`,
        );
        assert.equal(previewRes.status, 200);
        const preview = previewRes.json.preview as {
          priorOffensesCount: number;
          nextOffenseNumber: number;
          recommendedPunishmentType: string;
        };
        assert.equal(preview.priorOffensesCount, idx);
        assert.equal(preview.nextOffenseNumber, idx + 1);

        const issueRes = await apiFetch(base, agentJar, '/api/v1/staff/punishments', {
          method: 'POST',
          body: JSON.stringify({
            platform: 'support',
            targetEmail: 'targetplayer@example.com',
            reasonId: customReasonId,
            useEscalation: false,
            punishmentType: 'warning',
            durationMinutes: 1,
            punishmentCode: 'HACK999',
            reasonText: `Support offense cycle #${idx + 1}`,
          }),
        });
        assert.equal(issueRes.status, 201);
        const p = issueRes.json.punishment as {
          id: string;
          punishmentCode: string;
          offenseNumber: number;
          punishmentType: string;
          durationMinutes: number | null;
          platform: string;
        };
        assert.equal(p.platform, 'support');
        assert.match(p.punishmentCode, /^[A-Z]{3}[0-9]{4}$/);
        assert.notEqual(p.punishmentCode, 'HACK999');
        assert.equal(p.offenseNumber, idx + 1);
        issuedTypes.push({
          id: p.id,
          code: p.punishmentCode,
          offenseNumber: p.offenseNumber,
          punishmentType: p.punishmentType,
          durationMinutes: p.durationMinutes,
        });
      }

      assert.deepEqual(
        issuedTypes.map((x) => [x.punishmentType, x.durationMinutes]),
        [
          ['blacklist', 60],
          ['blacklist', 1440],
          ['blacklist', 10080],
          ['blacklist', 43200],
          ['blacklist', 129600],
        ],
      );

      // 5. All 5 evidence types uploaded onto a punishment & served safely
      const mp4Buf = Buffer.concat([
        Buffer.from([0x00, 0x00, 0x00, 0x18]),
        Buffer.from('ftypisom', 'ascii'),
        Buffer.from([0x00, 0x00, 0x02, 0x00]),
      ]);
      const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const evidencePayloads = [
        {
          evidenceType: 'file',
          title: 'Raw Attachment',
          originalName: 'audit.txt',
          mimeType: 'text/plain',
          contentBase64: Buffer.from('Line A\nLine B').toString('base64'),
        },
        {
          evidenceType: 'image',
          title: 'Screenshot',
          originalName: 'snap.png',
          contentBase64: pngBuf.toString('base64'),
        },
        {
          evidenceType: 'text',
          title: 'Written Transcript',
          note: 'Player repeated prohibited solicitation 5 times.',
        },
        {
          evidenceType: 'video',
          title: 'Gameplay Clip',
          originalName: 'clip.mp4',
          contentBase64: mp4Buf.toString('base64'),
        },
        {
          evidenceType: 'link',
          title: 'Reference Link',
          url: 'https://mapleclient.net/rules',
        },
      ];

      for (const ev of evidencePayloads) {
        const addEv = await apiFetch(
          base,
          agentJar,
          `/api/v1/staff/punishments/${encodeURIComponent(issuedTypes[0].id)}/evidences`,
          {
            method: 'POST',
            body: JSON.stringify(ev),
          },
        );
        assert.equal(addEv.status, 201);
      }

      const listPun = await apiFetch(base, agentJar, '/api/v1/staff/punishments?platform=support');
      assert.equal(listPun.status, 200);
      const firstPun = (listPun.json.punishments as {id: string; evidences: {evidenceType: string; downloadUrl: string | null}[]}[])
        .find((p) => p.id === issuedTypes[0].id)!;
      assert.equal(firstPun.evidences.length, 5);

      const fileEv = firstPun.evidences.find((e) => e.evidenceType === 'file')!;
      const vidEv = firstPun.evidences.find((e) => e.evidenceType === 'video')!;
      const dlFile = await apiFetch(base, adminJar, fileEv.downloadUrl!);
      assert.equal(dlFile.status, 200);
      assert.match(dlFile.headers.get('content-disposition') ?? '', /^attachment;/);
      assert.equal(dlFile.headers.get('x-content-type-options'), 'nosniff');

      const dlVid = await apiFetch(base, adminJar, vidEv.downloadUrl!);
      assert.equal(dlVid.status, 200);
      assert.match(dlVid.headers.get('content-disposition') ?? '', /^inline;/);
      assert.equal(dlVid.headers.get('content-type'), 'video/mp4');

      // Verify active support blacklists appear in dedicated list & block ticket submission
      const blListRes = await apiFetch(base, agentJar, '/api/v1/staff/punishments/support-blacklist');
      assert.equal(blListRes.status, 200);
      assert.ok((blListRes.json.blacklist as {id: string}[]).some((b) => b.id === issuedTypes[0].id));

      const blockedTicketAttempt = await apiFetch(base, customerJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'TargetPlayer',
          senderEmail: 'targetplayer@example.com',
          category: 'suggestions-feedback',
          priority: 'medium',
          subject: 'Blocked support attempt',
          description: 'Should be rejected while blacklisted.',
        }),
      });
      assert.equal(blockedTicketAttempt.status, 403);
      assert.equal(blockedTicketAttempt.json.code, 'SUPPORT_BLACKLISTED');

      // Revoke all 5 active support blacklists so customer can open a ticket & view agent PFP
      for (const issued of issuedTypes) {
        await apiFetch(base, adminJar, `/api/v1/staff/punishments/${encodeURIComponent(issued.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({status: 'revoked', reason: 'Test cleanup'}),
        });
      }

      // 6. Verify all 6 uploaded mascot PFP files exist & are seeded, selectable by agents, and visible to customers in ticket + email
      assert.equal(SEEDED_AGENT_PFP_ICONS.length, 6);
      for (const seeded of SEEDED_AGENT_PFP_ICONS) {
        const diskPath = path.resolve(process.cwd(), 'public', seeded.imageUrl.replace(/^\/+/, ''));
        assert.ok(fs.existsSync(diskPath), `Missing seeded PFP asset at ${diskPath}`);
      }

      const iconsListRes = await apiFetch(base, agentJar, '/api/v1/support/agent/icons');
      assert.equal(iconsListRes.status, 200);
      const iconsList = iconsListRes.json.icons as {id: string; imageUrl: string}[];
      assert.ok(iconsList.some((ic) => ic.id === 'icon_snow_penguin'));

      const setPfpRes = await apiFetch(base, agentJar, '/api/v1/support/agent/profile-icon', {
        method: 'PUT',
        body: JSON.stringify({iconId: 'icon_snow_penguin'}),
      });
      assert.equal(setPfpRes.status, 200);

      // Customer submits a ticket with their active Microsoft session -> agent replies -> customer sees agent PFP
      const custLoginJar = customerJar;

      const ticketRes = await apiFetch(base, custLoginJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'TargetPlayer',
          senderEmail: 'targetplayer@example.com',
          category: 'suggestions-feedback',
          priority: 'medium',
          subject: 'Customer sees agent PFP test',
          description: 'Checking agent profile avatar visibility.',
        }),
      });
      assert.equal(ticketRes.status, 201);
      const ticketId = (ticketRes.json.ticket as {id: string}).id;

      // Assign agent & send public reply
      const claimRes = await apiFetch(
        base,
        agentJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({assignedAgentId: agentUserId}),
        },
      );
      assert.equal(claimRes.status, 200);

      const agentReplyRes = await apiFetch(
        base,
        agentJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            visibility: 'public',
            body: 'Hello! Checking your request now.',
          }),
        },
      );
      assert.equal(agentReplyRes.status, 200);

      const custDetailRes = await apiFetch(
        base,
        custLoginJar,
        `/api/v1/support/requests/${encodeURIComponent(ticketId)}`,
      );
      assert.equal(custDetailRes.status, 200);
      const custDetail = custDetailRes.json.ticket as {
        assignedAgentIconUrl: string | null;
        messages: {authorRole: string; authorIconUrl: string | null}[];
      };
      const expectedPenguinUrl = SEEDED_AGENT_PFP_ICONS.find((i) => i.id === 'icon_snow_penguin')!.imageUrl;
      assert.equal(custDetail.assignedAgentIconUrl, expectedPenguinUrl);
      const staffMsg = custDetail.messages.find((m) => m.authorRole === 'agent');
      assert.ok(staffMsg);
      assert.equal(staffMsg.authorIconUrl, expectedPenguinUrl);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Maple Account IP block allows Support Center, account warning keeps account active, and notification preferences dispatch Discord DM', async () => {
  const cfg = buildPunishmentTestConfig();
  cfg.discord.botToken = 'test-discord-bot-token-for-dm';
  const discordCalls: {url: string; body: Record<string, unknown>}[] = [];
  const mockDiscordFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    discordCalls.push({url, body: parsedBody});
    if (url.endsWith('/users/@me/channels')) {
      return new Response(JSON.stringify({id: 'dm_channel_123'}), {status: 200});
    }
    return new Response(JSON.stringify({id: 'dm_msg_123'}), {status: 200});
  }) as typeof fetch;

  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      discordFetch: mockDiscordFetch,
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const playerJar = new CookieJar();

      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'AdminTwo',
        email: 'supportadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const playerUser = await createVerifiedMicrosoftUser(db, {
        handle: 'PrefPlayer',
        email: 'prefplayer@example.com',
        role: 'player',
      });
      playerJar.capture(new Response(null, {headers: {'set-cookie': playerUser.cookieHeader!}}));
      const playerId = playerUser.userId;

      await db.execute(
        `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
         VALUES ('ld_notify_1', $1, '987654321098765432', 'pref_dc', 'Pref DC', NULL, $2, $2)`,
        [playerId, new Date().toISOString()],
      );

      // Default preference is 'both', update to 'discord'
      const prefRes = await apiFetch(base, playerJar, '/api/v1/account/preferences', {
        method: 'PATCH',
        body: JSON.stringify({punishmentNotifyPreference: 'discord'}),
      });
      assert.equal(prefRes.status, 200);
      assert.equal(prefRes.json.punishmentNotifyPreference, 'discord');

      // Maple Account warning (1st offense for pr_account_conduct) dispatches Discord DM and keeps player account active
      // Even if caller supplies punishmentType: 'block' & useEscalation: false, server enforces the configured rule.
      const warnRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'account',
          targetUserId: playerId,
          reasonId: 'pr_account_conduct',
          useEscalation: false,
          punishmentType: 'block',
          durationMinutes: 9999,
          reasonText: 'Toxic message in Maple Account chat',
        }),
      });
      assert.equal(warnRes.status, 201);
      const warnPun = warnRes.json.punishment as {
        platform: string;
        punishmentType: string;
        durationMinutes: number | null;
        notifyDiscordStatus: string;
        notifyEmailStatus: string;
      };
      assert.equal(warnPun.platform, 'account');
      assert.equal(warnPun.punishmentType, 'warning');
      assert.equal(warnPun.durationMinutes, null);
      assert.equal(warnPun.notifyDiscordStatus, 'sent');
      assert.equal(warnPun.notifyEmailStatus, 'skipped_pref');
      assert.equal(discordCalls.length, 2);

      // Account stays active after warning
      const meAfterWarn = await apiFetch(base, playerJar, '/api/v1/auth/me');
      assert.equal((meAfterWarn.json.account as {accountStatus: string}).accountStatus, 'active');

      // Switch to 'none' -> next punishment skips both DM and email
      await apiFetch(base, playerJar, '/api/v1/account/preferences', {
        method: 'PATCH',
        body: JSON.stringify({punishmentNotifyPreference: 'none'}),
      });

      // Maple Account temp_block blocks IP (127.0.0.1) from main website while STILL allowing Support Center
      const accountBlockRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'account',
          targetUserId: playerId,
          targetIp: '127.0.0.1',
          reasonId: 'pr_account_abuse',
          useEscalation: true,
          reasonText: 'API scraping',
        }),
      });
      assert.equal(accountBlockRes.status, 201);
      const accountPun = accountBlockRes.json.punishment as {
        id: string;
        platform: string;
        punishmentType: string;
        notifyDiscordStatus: string;
        notifyEmailStatus: string;
      };
      assert.equal(accountPun.platform, 'account');
      assert.equal(accountPun.punishmentType, 'temp_block');
      assert.equal(accountPun.notifyDiscordStatus, 'skipped_pref');
      assert.equal(accountPun.notifyEmailStatus, 'skipped_pref');
      assert.equal(discordCalls.length, 2); // No new DM sent

      // Non-support route is IP-blocked
      const mainSiteCheck = await apiFetch(base, null, '/api/v1/store/cosmetics');
      assert.equal(mainSiteCheck.status, 403);
      assert.equal(mainSiteCheck.json.code, 'WEBSITE_IP_BLOCKED');

      // Support Center route is STILL allowed for the Maple Account-blocked user!
      const supportCheck = await apiFetch(base, playerJar, '/api/v1/support/requests');
      assert.equal(supportCheck.status, 200);

      // Account punishment history redacts raw targetIp
      const ownPunRes = await apiFetch(base, playerJar, '/api/v1/account/punishments');
      assert.equal(ownPunRes.status, 200);
      const ownList = ownPunRes.json.punishments as {targetIp: string | null}[];
      assert.ok(ownList.length >= 2);
      assert.ok(ownList.every((item) => item.targetIp === null));
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Max-offense overflow policy supports repeat_last, custom, multiply_duration, reset_cycle, and strict API validation', async () => {
  const steps = [
    {offenseNumber: 1, punishmentType: 'warning' as const, durationMinutes: null, label: 'Warn'},
    {offenseNumber: 2, punishmentType: 'temp_block' as const, durationMinutes: 1440, label: '24h Block'},
  ];

  // Within bounds: no overflow
  const within = computeEscalationForReason(steps, 1, {mode: 'reset_cycle'});
  assert.equal(within.overflowApplied, false);
  assert.equal(within.maxOffenseMode, null);
  assert.equal(within.recommendedPunishmentType, 'temp_block');
  assert.equal(within.recommendedDurationMinutes, 1440);

  // repeat_last (default)
  const repeat = computeEscalationForReason(steps, 2, {mode: 'repeat_last'});
  assert.equal(repeat.overflowApplied, true);
  assert.equal(repeat.maxOffenseMode, 'repeat_last');
  assert.equal(repeat.recommendedPunishmentType, 'temp_block');
  assert.equal(repeat.recommendedDurationMinutes, 1440);

  // custom
  const custom = computeEscalationForReason(steps, 2, {
    mode: 'custom',
    punishmentType: 'block',
    durationMinutes: null,
    label: 'Permanent Account Block',
  });
  assert.equal(custom.overflowApplied, true);
  assert.equal(custom.maxOffenseMode, 'custom');
  assert.equal(custom.recommendedPunishmentType, 'block');
  assert.equal(custom.recommendedDurationMinutes, null);
  assert.equal(custom.recommendedLabel, 'Permanent Account Block');

  // multiply_duration with cap
  const mult1 = computeEscalationForReason(steps, 2, {
    mode: 'multiply_duration',
    durationMultiplier: 2,
    maxDurationMinutes: 4000,
  });
  assert.equal(mult1.overflowApplied, true);
  assert.equal(mult1.recommendedDurationMinutes, 2880);
  const mult2 = computeEscalationForReason(steps, 3, {
    mode: 'multiply_duration',
    durationMultiplier: 2,
    maxDurationMinutes: 4000,
  });
  assert.equal(mult2.recommendedDurationMinutes, 4000); // capped

  // reset_cycle
  const reset1 = computeEscalationForReason(steps, 2, {mode: 'reset_cycle'});
  assert.equal(reset1.overflowApplied, true);
  assert.equal(reset1.recommendedPunishmentType, 'warning');
  const reset2 = computeEscalationForReason(steps, 3, {mode: 'reset_cycle'});
  assert.equal(reset2.recommendedPunishmentType, 'temp_block');

  // Validation guards
  assert.equal(
    validateMaxOffensePolicy(
      {mode: 'custom', punishmentType: 'blacklist', durationMinutes: null},
      'support',
    ).ok,
    false,
  );
  assert.equal(
    validateMaxOffensePolicy(
      {mode: 'custom', punishmentType: 'mute', durationMinutes: 60},
      'account',
    ).ok,
    false,
  );
  assert.equal(
    validateMaxOffensePolicy({mode: 'multiply_duration', durationMultiplier: 0.5}, 'discord').ok,
    false,
  );
  assert.equal(
    validateMaxOffensePolicy(
      {mode: 'custom', punishmentType: 'blacklist', durationMinutes: 10080, label: '7d Blacklist'},
      'support',
    ).ok,
    true,
  );

  // End-to-end API persistence + auto-application past max offense
  const cfg = buildPunishmentTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const playerJar = new CookieJar();

      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'OverflowAdmin',
        email: 'supportadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const playerUser = await createVerifiedMicrosoftUser(db, {
        handle: 'OverflowUser',
        email: 'overflow@example.com',
        role: 'player',
      });
      playerJar.capture(new Response(null, {headers: {'set-cookie': playerUser.cookieHeader!}}));
      const playerId = playerUser.userId;

      // Reject disallowed overflow policy on POST
      const badCreate = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          label: 'Bad Overflow',
          escalationSteps: [{offenseNumber: 1, punishmentType: 'blacklist', durationMinutes: 60, label: '1h'}],
          maxOffensePolicy: {mode: 'custom', punishmentType: 'blacklist', durationMinutes: null},
        }),
      });
      assert.equal(badCreate.status, 400);

      // Create Discord reason with 1 tier + custom overflow to permanent ban
      const createRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Overflow Test Rule',
          escalationSteps: [{offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'}],
          maxOffensePolicy: {
            mode: 'custom',
            punishmentType: 'perm_ban',
            durationMinutes: null,
            label: 'Final Perm Ban',
          },
        }),
      });
      assert.equal(createRes.status, 201);
      const reasonId = (createRes.json.reason as {id: string; maxOffensePolicy: {mode: string}}).id;
      assert.equal(
        (createRes.json.reason as {maxOffensePolicy: {mode: string}}).maxOffensePolicy.mode,
        'custom',
      );

      // Offense #1 -> warning
      const p1 = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'discord',
          targetUserId: playerId,
          reasonId,
          reasonText: 'Offense 1',
        }),
      });
      assert.equal(p1.status, 201);
      assert.equal((p1.json.punishment as {punishmentType: string}).punishmentType, 'warning');

      // Preview offense #2 -> overflowApplied === true, perm_ban
      const prevRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/staff/punishments/escalation-preview?reasonId=${encodeURIComponent(reasonId)}&targetUserId=${encodeURIComponent(playerId)}`,
      );
      assert.equal(prevRes.status, 200);
      const preview = prevRes.json.preview as {
        overflowApplied: boolean;
        maxOffenseMode: string;
        recommendedPunishmentType: string;
      };
      assert.equal(preview.overflowApplied, true);
      assert.equal(preview.maxOffenseMode, 'custom');
      assert.equal(preview.recommendedPunishmentType, 'perm_ban');

      // Offense #2 -> automatically applies custom overflow perm_ban
      const p2 = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'discord',
          targetUserId: playerId,
          reasonId,
          reasonText: 'Offense 2 past max',
        }),
      });
      assert.equal(p2.status, 201);
      assert.equal((p2.json.punishment as {punishmentType: string}).punishmentType, 'perm_ban');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Regression: punishment reason update repairs missing max_offense_policy_json via 0056, supports PUT/PATCH, preserves omitted fields, handles 400/403/404/409, and logs audit entries', async () => {
  const cfg = buildPunishmentTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    // Simulate a legacy DB that recorded migration 0030 before max_offense_policy_json existed,
    // verify migration 0056 backfills/restores the column safely on re-run.
    await db.execute(`DELETE FROM schema_migrations WHERE version = '0056'`);
    const hasColRes = await db.queryAll<{name: string}>(`PRAGMA table_info(maple_punishment_reasons)`);
    assert.ok(hasColRes.some((c) => c.name === 'max_offense_policy_json'));
    await db.execute(
      `UPDATE maple_punishment_reasons SET max_offense_policy_json = '' WHERE id = 'pr_discord_spam'`,
    );
    await runMigrations(db);
    const repaired = await db.queryOne<{max_offense_policy_json: string}>(
      `SELECT max_offense_policy_json FROM maple_punishment_reasons WHERE id = 'pr_discord_spam'`,
    );
    assert.equal(repaired?.max_offense_policy_json, '{"mode":"repeat_last"}');

    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const staffJar = new CookieJar();

      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'ReasonFixAdmin',
        email: 'reasonfixadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const staffUser = await createVerifiedMicrosoftUser(db, {
        handle: 'ReasonFixStaff',
        email: 'reasonfixstaff@mapleclient.net',
        role: 'staff',
      });
      staffJar.capture(new Response(null, {headers: {'set-cookie': staffUser.cookieHeader!}}));

      // Create two reasons with explicit custom maxOffensePolicy & sortOrder
      const r1Res = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Original Reason One',
          description: 'Initial desc',
          sortOrder: 5,
          isActive: true,
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
          maxOffensePolicy: {
            mode: 'custom',
            punishmentType: 'perm_ban',
            durationMinutes: null,
            label: 'Final Perm',
          },
        }),
      });
      assert.equal(r1Res.status, 201);
      const r1Id = (r1Res.json.reason as {id: string}).id;

      const r2Res = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Existing Reason Two',
          sortOrder: 6,
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(r2Res.status, 201);

      // PUT omitting maxOffensePolicy and isActive preserves existing values; sortOrder 0 is preserved
      const putRes = await apiFetch(base, adminJar, `/api/v1/staff/punishments/reasons/${r1Id}`, {
        method: 'PUT',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Updated Reason One',
          description: 'Updated desc',
          sortOrder: 0,
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
            {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 60, label: '1h Mute'},
          ],
        }),
      });
      assert.equal(putRes.status, 200);
      const updated1 = putRes.json.reason as {
        label: string;
        sortOrder: number;
        isActive: boolean;
        maxOffensePolicy: {mode: string; punishmentType?: string};
      };
      assert.equal(updated1.label, 'Updated Reason One');
      assert.equal(updated1.sortOrder, 0);
      assert.equal(updated1.isActive, true);
      assert.equal(updated1.maxOffensePolicy.mode, 'custom');
      assert.equal(updated1.maxOffensePolicy.punishmentType, 'perm_ban');

      // PATCH works identically and respects explicit isActive: false
      const patchRes = await apiFetch(base, adminJar, `/api/v1/staff/punishments/reasons/${r1Id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Patched Reason One',
          isActive: false,
          sortOrder: 0,
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(patchRes.status, 200);
      assert.equal((patchRes.json.reason as {isActive: boolean}).isActive, false);
      assert.equal((patchRes.json.reason as {label: string}).label, 'Patched Reason One');

      // Duplicate label on same platform returns 409 Conflict instead of generic 500
      const dupRes = await apiFetch(base, adminJar, `/api/v1/staff/punishments/reasons/${r1Id}`, {
        method: 'PUT',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Existing Reason Two',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(dupRes.status, 409);

      // Nonexistent reason ID returns 404
      const missingRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons/does_not_exist_123', {
        method: 'PUT',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Ghost Reason',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(missingRes.status, 404);

      // Non-admin staff receives 403
      const forbiddenRes = await apiFetch(base, staffJar, `/api/v1/staff/punishments/reasons/${r1Id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Unauthorized Edit',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(forbiddenRes.status, 403);

      // Invalid platform or sortOrder returns 400
      const badSortRes = await apiFetch(base, adminJar, `/api/v1/staff/punishments/reasons/${r1Id}`, {
        method: 'PUT',
        body: JSON.stringify({
          platform: 'discord',
          label: 'Bad Sort',
          sortOrder: 'not-a-number',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: 'Warn'},
          ],
        }),
      });
      assert.equal(badSortRes.status, 400);

      // Audit logs preserved
      const auditCount = await db.queryOne<{cnt: number}>(
        `SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE target_user_id = $1 AND action_type = 'punishment_reason_updated'`,
        [r1Id],
      );
      assert.ok(Number(auditCount?.cnt ?? 0) >= 2, 'Expected audit log entries for reason updates');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

