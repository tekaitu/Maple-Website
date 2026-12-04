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
} from '../server/services/punishmentsRepo.ts';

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

      // 1. Register admin, regular staff agent, and target customer
      const adminReg = await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'RootAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      assert.equal(adminReg.status, 201);

      const agentReg = await apiFetch(base, agentJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'ModAgent',
          email: 'modagent@example.com',
          password: 'ModPassword!123',
        }),
      });
      assert.equal(agentReg.status, 201);
      const agentUserId = (agentReg.json.account as {id: string}).id;

      // Grant staff role (not admin) & join support team
      await db.execute(`UPDATE maple_users SET role = 'staff' WHERE id = $1`, [agentUserId]);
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

      const custReg = await apiFetch(base, customerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TargetPlayer',
          email: 'targetplayer@example.com',
          password: 'TargetPassword!123',
        }),
      });
      assert.equal(custReg.status, 201);
      const custUserId = (custReg.json.account as {id: string}).id;

      const nowIso = new Date().toISOString();
      await db.execute(
        `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
         VALUES ('ld_p_test', $1, '123450987654321098', 'target_dc_tag', 'Target DC', NULL, $2, $2)`,
        [custUserId, nowIso],
      );
      await db.execute(
        `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
         VALUES ('lm_p_test', $1, 'msa_p_test', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'TargetMcIgn', 'https://example.com/skin.png', 'classic', 1, $2, $2)`,
        [custUserId, nowIso],
      );

      // 2. Verify resolve-target searches cleanly across all 4 platforms
      for (const [platform, query] of [
        ['discord', '123450987654321098'],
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

      const createReasonRes = await apiFetch(base, adminJar, '/api/v1/staff/punishments/reasons', {
        method: 'POST',
        body: JSON.stringify({
          platform: 'support',
          label: 'Ticket Spam / False Reports',
          description: 'Repeated abusive or spam support tickets.',
          escalationSteps: [
            {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: '1st Offense Warning'},
            {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 60, label: '1h Ticket Restriction'},
            {offenseNumber: 3, punishmentType: 'mute', durationMinutes: 1440, label: '24h Ticket Restriction'},
            {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 4320, label: '3d Support Ban'},
            {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: 'Permanent Support Ban'},
          ],
        }),
      });
      assert.equal(createReasonRes.status, 201);
      const customReasonId = (createReasonRes.json.reason as {id: string}).id;

      // 4. Issue 4 offenses for the same reason -> 5th offense auto-escalates to perm_ban!
      const issuedTypes: {code: string; offenseNumber: number; punishmentType: string; id: string}[] = [];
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
            useEscalation: true,
            // Verify server ignores arbitrary client punishmentCode edits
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
        });
      }

      assert.deepEqual(
        issuedTypes.map((x) => x.punishmentType),
        ['warning', 'mute', 'mute', 'temp_ban', 'perm_ban'],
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

      // Lift the ban so customer can open a ticket & view agent PFP
      await apiFetch(base, adminJar, `/api/v1/staff/punishments/${encodeURIComponent(issuedTypes[4].id)}`, {
        method: 'PATCH',
        body: JSON.stringify({status: 'revoked', reason: 'Test cleanup'}),
      });
      await apiFetch(base, adminJar, `/api/v1/staff/punishments/${encodeURIComponent(issuedTypes[3].id)}`, {
        method: 'PATCH',
        body: JSON.stringify({status: 'revoked', reason: 'Test cleanup'}),
      });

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

      // Customer logs back in & submits a ticket -> agent replies -> customer sees agent PFP on ticket detail & thread
      const custLoginJar = new CookieJar();
      const loginCust = await apiFetch(base, custLoginJar, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'targetplayer@example.com',
          password: 'TargetPassword!123',
        }),
      });
      assert.equal(loginCust.status, 200);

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
