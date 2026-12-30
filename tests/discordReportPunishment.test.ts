import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {
  buildReportPunishmentContextNote,
  canReviewDiscordReport,
  formatReportEvidenceSummary,
  isSafeHttpUrl,
  validateReportImageEvidence,
} from '../shared/discordReports.ts';

// Valid 1x1 transparent PNG
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const BOT_SECRET = 'test-discord-bot-secret-0123456789abcdef';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'discord-report-test-session-secret-0123456789abcdef012345',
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
      botSecret: BOT_SECRET,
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
      emails: ['modadmin@mapleclient.net'],
      adminPasscode: 'mod-admin-secret-01',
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
      if (!val) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }
  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiReq(
  baseUrl: string,
  jar: CookieJar | null,
  path: string,
  init: RequestInit = {},
): Promise<{status: number; json: Record<string, unknown>; res: Response}> {
  const headers = new Headers(init.headers);
  if (!headers.has('X-Requested-With')) headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (jar) {
    const c = jar.header();
    if (c) headers.set('Cookie', c);
  }
  const res = await fetch(`${baseUrl}${path}`, {...init, headers});
  jar?.capture(res);
  const ct = res.headers.get('content-type') ?? '';
  const json = ct.includes('application/json') ? ((await res.json()) as Record<string, unknown>) : {};
  return {status: res.status, json, res};
}

test('pure discord report helpers validate evidence images, URLs, and review state', () => {
  assert.equal(isSafeHttpUrl('https://cdn.discordapp.com/attachments/1/2/proof.png'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:image/png;base64,abc'), false);

  const validImg = validateReportImageEvidence({
    base64: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
    fileName: '../../evil/proof.png',
  });
  assert.equal(validImg.ok, true);
  if (validImg.ok) {
    assert.equal(validImg.value.imageMime, 'image/png');
    assert.equal(validImg.value.imageName, 'proof.png');
    assert.ok((validImg.value.sizeBytes ?? 0) > 0);
  }

  const spoofedImg = validateReportImageEvidence({
    base64: Buffer.from('not really a png file at all').toString('base64'),
    mimeType: 'image/png',
    fileName: 'fake.png',
  });
  assert.equal(spoofedImg.ok, false);

  assert.equal(canReviewDiscordReport('open', null), true);
  assert.equal(canReviewDiscordReport('reviewing', null), true);
  assert.equal(canReviewDiscordReport('dismissed', null), false);
  assert.equal(canReviewDiscordReport('actioned', null), false);
  assert.equal(canReviewDiscordReport('open', 'pun_123'), false);

  const summary = formatReportEvidenceSummary({
    id: 'mrep_abc123',
    targetDiscordId: '111222333444555666',
    targetUsername: 'bad_actor',
    linkedMinecraftUsername: 'StevePlayer',
    linkedMinecraftUuid: '550e8400-e29b-41d4-a716-446655440000',
    channelName: 'general-chat',
    channelId: '999888777666555444',
    messageId: '888777666555444333',
    messageTimestampIso: '2026-12-30T10:00:00.000Z',
    messageContent: 'Inappropriate message content',
    reason: 'Offensive language',
  });
  assert.match(summary, /Source: Discord Report \(mrep_abc123\)/);
  assert.match(summary, /StevePlayer/);
  assert.match(summary, /#general-chat/);
  assert.match(summary, /Inappropriate message content/);

  const note = buildReportPunishmentContextNote({
    id: 'mrep_abc123',
    targetDiscordId: '111222333444555666',
    targetUsername: 'bad_actor',
    channelName: 'general-chat',
    messageContent: 'hello world',
    reason: 'Test reason',
  });
  assert.match(note, /\[Discord Report mrep_abc123\]/);
});

test('Discord report review, evidence preservation, Not a Violation, punishment sync, and duplicate prevention work end-to-end', async () => {
  const config = buildTestConfig();
  const db = createDatabase(config);
  await runMigrations(db);
  await ensureSupportSeeded(db);

  const {app} = await createMapleApp({config, db, skipFrontend: true});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Register Admin Staff & Linked Player & Regular Non-Staff User
    const adminJar = new CookieJar();
    const adminReg = await apiReq(baseUrl, adminJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'modadmin@mapleclient.net',
        handle: 'ModAdmin',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminUserId = (adminReg.json.account as {id: string}).id;
    await db.execute(`UPDATE maple_users SET role = 'admin' WHERE id = $1`, [adminUserId]);

    const playerJar = new CookieJar();
    const playerReg = await apiReq(baseUrl, playerJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'linkedplayer@example.com',
        handle: 'LinkedPlayer',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(playerReg.status, 201);
    const playerUserId = (playerReg.json.account as {id: string}).id;

    // Link Discord + Minecraft authoritatively for player
    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, linked_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)`,
      ['ldi_test_1', playerUserId, '222333444555666777', 'linked_dc_user', 'Linked DC', nowIso],
    );
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, verified_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [
        'lmi_test_1',
        playerUserId,
        'ms_sub_test_1',
        '123e4567-e89b-12d3-a456-426614174000',
        'LinkedMcIGN',
        'https://crafatar.com/skins/123e4567e89b12d3a456426614174000',
        nowIso,
      ],
    );

    // 2. Reject bot report submission with wrong secret
    const badBot = await apiReq(baseUrl, null, '/api/v1/discord/bot/moderation/reports', {
      method: 'POST',
      headers: {Authorization: 'Bearer wrong-secret'},
      body: JSON.stringify({targetDiscordId: '222333444555666777', reason: 'Swearing'}),
    });
    assert.equal(badBot.status, 401);

    // 3. Submit enriched Discord report with screenshot for LINKED user
    const createLinkedReport = await apiReq(baseUrl, null, '/api/v1/discord/bot/moderation/reports', {
      method: 'POST',
      headers: {Authorization: `Bearer ${BOT_SECRET}`},
      body: JSON.stringify({
        source: 'discord_report',
        reporterDiscordId: 'auto-mod-bot',
        reporterUsername: 'Maple Auto-Detector',
        targetDiscordId: '222333444555666777',
        targetUsername: 'linked_dc_user',
        channelId: '555666777888999000',
        channelName: 'public-chat',
        messageId: '777888999000111222',
        messageContent: 'Offensive message reported from Discord',
        messageTimestampIso: '2026-12-30T11:30:00.000Z',
        reason: 'Offensive language detected',
        evidenceImageBase64: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
        evidenceImageName: 'discord-msg-proof.png',
      }),
    });
    assert.equal(createLinkedReport.status, 201);
    const linkedReport = createLinkedReport.json.report as Record<string, unknown>;
    const linkedReportId = String(linkedReport.id);
    assert.equal(linkedReport.status, 'open');
    assert.equal(linkedReport.linkedMinecraftUsername, 'LinkedMcIGN');
    assert.equal(linkedReport.hasEvidenceImage, true);
    assert.equal(linkedReport.channelName, 'public-chat');
    assert.equal(linkedReport.messageContent, 'Offensive message reported from Discord');
    // Confirm report creation did NOT auto-punish
    const playerPunsBefore = await apiReq(baseUrl, playerJar, '/api/v1/account/punishments');
    assert.equal((playerPunsBefore.json.punishments as unknown[]).length, 0);

    // 4. Submit report for UNLINKED Discord user (must never guess Minecraft account)
    const createUnlinkedReport = await apiReq(baseUrl, null, '/api/v1/discord/bot/moderation/reports', {
      method: 'POST',
      headers: {Authorization: `Bearer ${BOT_SECRET}`},
      body: JSON.stringify({
        targetDiscordId: '999888777666555444',
        targetUsername: 'stranger_dc',
        channelId: '555666777888999000',
        channelName: 'lobby',
        messageContent: 'Suspicious spam link',
        reason: 'Suspicious behavior',
      }),
    });
    assert.equal(createUnlinkedReport.status, 201);
    const unlinkedReportId = String((createUnlinkedReport.json.report as {id: string}).id);

    // 5. Evidence image auth checks: non-staff blocked, authorized staff gets PNG + nosniff
    const playerImgTry = await apiReq(
      baseUrl,
      playerJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/evidence/image`,
    );
    assert.equal(playerImgTry.status, 403);

    const staffImgRes = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/evidence/image`,
    );
    assert.equal(staffImgRes.status, 200);
    assert.equal(staffImgRes.res.headers.get('content-type'), 'image/png');
    assert.equal(staffImgRes.res.headers.get('x-content-type-options'), 'nosniff');

    // 6. Prefill check: linked report returns verified MC candidate; unlinked returns warning & null candidate
    const linkedPrefillRes = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/punishment-prefill`,
    );
    assert.equal(linkedPrefillRes.status, 200);
    const linkedPrefill = linkedPrefillRes.json.prefill as Record<string, unknown>;
    assert.equal(linkedPrefill.source, 'Discord Report');
    assert.equal(linkedPrefill.identityLinkStatus, 'linked');
    assert.equal((linkedPrefill.candidate as {minecraftUsername: string}).minecraftUsername, 'LinkedMcIGN');

    const unlinkedPrefillRes = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${unlinkedReportId}/punishment-prefill`,
    );
    assert.equal(unlinkedPrefillRes.status, 200);
    const unlinkedPrefill = unlinkedPrefillRes.json.prefill as Record<string, unknown>;
    assert.equal(unlinkedPrefill.identityLinkStatus, 'unlinked');
    assert.equal(unlinkedPrefill.candidate, null);
    assert.ok(typeof unlinkedPrefill.identityWarning === 'string');

    // 7. Mark unlinked report as Not a Violation: records reviewer/timestamp, preserves report, blocks re-review
    const notViolRes = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${unlinkedReportId}/not-violation`,
      {
        method: 'POST',
        body: JSON.stringify({resolutionNote: 'Checked context — harmless joke.'}),
      },
    );
    assert.equal(notViolRes.status, 200);
    const dismissedReport = notViolRes.json.report as Record<string, unknown>;
    assert.equal(dismissedReport.status, 'dismissed');
    assert.equal(dismissedReport.resolutionType, 'not_a_violation');
    assert.equal(dismissedReport.reviewedByHandle, 'ModAdmin');
    assert.ok(typeof dismissedReport.reviewedAtIso === 'string');
    assert.equal(dismissedReport.messageContent, 'Suspicious spam link');

    const doubleDismiss = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${unlinkedReportId}/not-violation`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(doubleDismiss.status, 409);

    // 8. Non-staff cannot issue punishment from report
    const nonStaffPun = await apiReq(baseUrl, playerJar, '/api/v1/staff/punishments', {
      method: 'POST',
      body: JSON.stringify({
        platform: 'discord',
        reasonId: 'fake',
        sourceReportId: linkedReportId,
      }),
    });
    assert.equal(nonStaffPun.status, 403);

    // 9. Lookup a real Discord punishment reason
    const reasonsRes = await apiReq(baseUrl, adminJar, '/api/v1/staff/punishments/reasons?platform=discord');
    assert.equal(reasonsRes.status, 200);
    const reasons = reasonsRes.json.reasons as Array<{id: string; label: string}>;
    assert.ok(reasons.length > 0);
    const reasonId = reasons[0].id;

    // 10. Failed punishment issuance (invalid reasonId) MUST leave report unresolved!
    const failedPun = await apiReq(baseUrl, adminJar, '/api/v1/staff/punishments', {
      method: 'POST',
      body: JSON.stringify({
        targetDiscordId: '222333444555666777',
        platform: 'discord',
        reasonId: 'nonexistent-reason-id',
        reasonText: 'Should fail',
        sourceReportId: linkedReportId,
      }),
    });
    assert.equal(failedPun.status, 404);
    const stillOpenPrefill = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/punishment-prefill`,
    );
    assert.equal(stillOpenPrefill.status, 200);

    // 11. Concurrent punishment attempts with same sourceReportId -> ONLY ONE succeeds, second gets 409
    const [attemptA, attemptB] = await Promise.all([
      apiReq(baseUrl, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: playerUserId,
          targetDiscordId: '222333444555666777',
          targetMinecraftUuid: '123e4567-e89b-12d3-a456-426614174000',
          targetMinecraftUsername: 'LinkedMcIGN',
          platform: 'discord',
          reasonId,
          reasonText: 'Confirmed violation from Discord report',
          sourceReportId: linkedReportId,
          sourceType: 'discord_report',
        }),
      }),
      apiReq(baseUrl, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: playerUserId,
          targetDiscordId: '222333444555666777',
          targetMinecraftUuid: '123e4567-e89b-12d3-a456-426614174000',
          targetMinecraftUsername: 'LinkedMcIGN',
          platform: 'discord',
          reasonId,
          reasonText: 'Duplicate concurrent click',
          sourceReportId: linkedReportId,
          sourceType: 'discord_report',
        }),
      }),
    ]);

    const statuses = [attemptA.status, attemptB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const winner = attemptA.status === 201 ? attemptA : attemptB;
    const punishment = winner.json.punishment as {
      id: string;
      punishmentCode: string;
      sourceReportId: string;
      sourceType: string;
      evidences: Array<{evidenceType: string; title: string; mimeType: string | null}>;
    };
    const linkedReportAfter = winner.json.linkedReport as Record<string, unknown>;

    assert.equal(punishment.sourceType, 'discord_report');
    assert.equal(punishment.sourceReportId, linkedReportId);
    assert.ok(punishment.evidences.some((e) => e.evidenceType === 'image' && e.mimeType === 'image/png'));
    assert.ok(punishment.evidences.some((e) => e.evidenceType === 'text' && e.title.includes(linkedReportId)));

    assert.equal(linkedReportAfter.status, 'actioned');
    assert.equal(linkedReportAfter.resolutionType, 'punishment');
    assert.equal(linkedReportAfter.linkedPunishmentId, punishment.id);
    assert.equal(linkedReportAfter.linkedPunishmentCode, punishment.punishmentCode);
    assert.equal(linkedReportAfter.reviewedByHandle, 'ModAdmin');
    assert.ok(typeof linkedReportAfter.reviewedAtIso === 'string');

    // 12. Verify punishment appears in player's My Profile -> Punishment History
    const playerPunsAfter = await apiReq(baseUrl, playerJar, '/api/v1/account/punishments');
    assert.equal(playerPunsAfter.status, 200);
    const history = playerPunsAfter.json.punishments as Array<{id: string; punishmentCode: string}>;
    assert.equal(history.length, 1);
    assert.equal(history[0].punishmentCode, punishment.punishmentCode);

    // 13. Trying to dismiss or re-prefill a punished report returns 409
    const postPunPrefill = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/punishment-prefill`,
    );
    assert.equal(postPunPrefill.status, 409);

    const postPunDismiss = await apiReq(
      baseUrl,
      adminJar,
      `/api/v1/staff/moderation/reports/${linkedReportId}/not-violation`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(postPunDismiss.status, 409);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
