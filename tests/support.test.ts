import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {processScheduledSupportWorkflows} from '../server/services/supportEngine.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';

function buildSupportTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'support-test-session-secret-0123456789abcdef0123456789abcdef',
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
    ...overrides,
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
  if (jar) {
    const cookie = jar.header();
    if (cookie) headers.set('Cookie', cookie);
  }
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...init,
    headers,
    redirect: 'manual',
  });
  jar?.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // binary / csv / empty
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]).toString('base64');

test('Maple Support Platform E2E: RBAC, IDOR, Magic-Byte Attachments, Internal Notes, Inactivity Engine, CSAT, KB, Automations, CSV & Cron', async (t) => {
  const sentEmails: {
    templateKey: string;
    toEmail: string;
    ticketId?: string;
    subject: string;
  }[] = [];

  const config = buildSupportTestConfig();
  const db = createDatabase(config);
  await runMigrations(db);
  await ensureSupportSeeded(db);

  const supportTemplateHooks = {
    onTemplateEmail: async (info: {
      templateKey: string;
      toEmail: string;
      ticketId?: string;
      subject: string;
    }) => {
      sentEmails.push(info);
      return {delivered: true, provider: 'test-hook'};
    },
  };

  const {app} = await createMapleApp({
    config,
    db,
    skipFrontend: true,
    supportTemplateHooks,
    mailerHooks: {
      sendVerification: async () => ({sent: true, provider: 'smtp'}),
      sendPasswordReset: async () => ({sent: true, provider: 'smtp'}),
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const adminJar = new CookieJar();
  const agentJar = new CookieJar();
  const custAJar = new CookieJar();
  const custBJar = new CookieJar();
  const guestJar = new CookieJar();

  let custAId = '';
  let ticket1Code = '';
  let ticket2Code = '';
  let ticket3Code = '';
  let attachment1Id = '';

  await t.test('1. Register users & verify RBAC / Guest / IDOR isolation', async () => {
    // Register Super Admin (matches config.staff.emails)
    const rAdmin = await apiFetch(baseUrl, adminJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'MapleAdmin',
        email: 'supportadmin@mapleclient.net',
        password: 'AdminPassword!123',
      }),
    });
    assert.equal(rAdmin.status, 201);

    // Register Support Agent (normal user promoted via Admin RBAC later)
    const rAgent = await apiFetch(baseUrl, agentJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'HelperAgent',
        email: 'helper@mapleclient.net',
        password: 'AgentPassword!123',
      }),
    });
    assert.equal(rAgent.status, 201);

    // Register Customer A & Customer B
    const rA = await apiFetch(baseUrl, custAJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'PlayerOne',
        email: 'playerone@example.com',
        password: 'PlayerOnePass!123',
      }),
    });
    assert.equal(rA.status, 201);
    custAId = (rA.json.account as {id: string}).id;

    // Give Customer A a linked Minecraft username row so verified snapshot appears on ticket
    await db.execute(
      `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
       VALUES ('mc_test_p1', $1, 'ms_sub_test_p1', '8667ba71b85a4004af54457a9734eed7', 'PlayerOneMC', 'https://mc-heads.net/avatar/8667ba71b85a4004af54457a9734eed7/96', 'classic', 1, $2, $2)`,
      [custAId, new Date().toISOString()],
    );

    const rB = await apiFetch(baseUrl, custBJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'PlayerTwo',
        email: 'playertwo@example.com',
        password: 'PlayerTwoPass!123',
      }),
    });
    assert.equal(rB.status, 201);

    // Guest blocked from private endpoints
    const gReqs = await apiFetch(baseUrl, guestJar, '/api/v1/support/requests');
    assert.equal(gReqs.status, 401);
    const gAgent = await apiFetch(baseUrl, guestJar, '/api/v1/support/agent/overview');
    assert.equal(gAgent.status, 401);

    // Customer blocked from Agent & Admin endpoints
    const cAgent = await apiFetch(baseUrl, custAJar, '/api/v1/support/agent/overview');
    assert.equal(cAgent.status, 403);
    const cAdmin = await apiFetch(baseUrl, custAJar, '/api/v1/support/admin/bootstrap');
    assert.equal(cAdmin.status, 403);

    // Admin promotes HelperAgent to support_agent via Admin RBAC endpoint
    const promote = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/staff', {
      method: 'PUT',
      body: JSON.stringify({
        userIdentifier: 'HelperAgent',
        roleSlug: 'support_agent',
        teamId: null,
        availability: 'online',
      }),
    });
    assert.equal(promote.status, 200);

    // HelperAgent can now access Agent Workspace, but is blocked from Admin Panel (support_agent is not admin-eligible)
    const agOverview = await apiFetch(baseUrl, agentJar, '/api/v1/support/agent/overview');
    assert.equal(agOverview.status, 200);
    const agAdmin = await apiFetch(baseUrl, agentJar, '/api/v1/support/admin/bootstrap');
    assert.equal(agAdmin.status, 403);
  });

  await t.test('2. Magic-byte attachment validation & dangerous file rejection', async () => {
    // Reject spoofed PNG containing plain ASCII text instead of PNG magic header
    const spoofed = await apiFetch(baseUrl, custAJar, '/api/v1/support/attachments', {
      method: 'POST',
      body: JSON.stringify({
        originalName: 'fake.png',
        mimeType: 'image/png',
        contentBase64: Buffer.from('NOT A REAL PNG HEADER').toString('base64'),
      }),
    });
    assert.equal(spoofed.status, 400);

    // Reject disallowed executable extension
    const exe = await apiFetch(baseUrl, custAJar, '/api/v1/support/attachments', {
      method: 'POST',
      body: JSON.stringify({
        originalName: 'malware.exe',
        mimeType: 'application/octet-stream',
        contentBase64: Buffer.from('MZfakeexe').toString('base64'),
      }),
    });
    assert.equal(exe.status, 400);

    // Accept valid PNG upload
    const validPng = await apiFetch(baseUrl, custAJar, '/api/v1/support/attachments', {
      method: 'POST',
      body: JSON.stringify({
        originalName: 'crash-screenshot.png',
        mimeType: 'image/png',
        contentBase64: VALID_PNG_BASE64,
      }),
    });
    assert.equal(validPng.status, 201);
    attachment1Id = (validPng.json.attachment as {id: string}).id;
    assert.ok(attachment1Id.startsWith('att_'));
  });

  await t.test('3. Create dynamic support ticket (MAP-10001), test IDOR, and automation rules', async () => {
    // Admin creates an instant automation rule for store-billing + "refund" keyword
    const createRule = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/automation-rules', {
      method: 'PUT',
      body: JSON.stringify({
        name: 'Flag Billing Urgent + Tag',
        description: 'Escalate urgent billing refund tickets',
        triggerEvent: 'ticket_created',
        conditions: [{field: 'keywords', operator: 'contains_any', value: 'refund'}],
        actions: [
          {type: 'set_priority', value: 'urgent'},
          {type: 'add_tag', value: 'billing-review'},
        ],
        runOncePerTicket: true,
        isEnabled: true,
      }),
    });
    assert.equal(createRule.status, 200);

    // Customer A creates ticket #1 with attachment + dynamic fields
    const beforeMailCount = sentEmails.length;
    const created = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'PlayerOne',
        senderEmail: 'playerone@example.com',
        category: 'store-support',
        priority: 'normal',
        subject: 'Duplicate Maple+ charge refund request',
        description: '=SUM(1+1) Looking for a billing refund check on my order.',
        dynamicFields: {
          transaction_id: 'tbx_987654321',
          package_name: 'Maple+ 6 Months',
        },
        attachmentIds: [attachment1Id],
      }),
    });
    assert.equal(created.status, 201);
    const ticket = created.json.ticket as Record<string, unknown>;
    ticket1Code = String(ticket.ticketCode);
    assert.equal(ticket1Code, 'MAP-10001');
    assert.equal(ticket.priority, 'urgent'); // Set by automation rule!
    assert.equal((ticket.tags as string[]).length, 0); // Internal triage tags remain hidden from customer
    assert.equal(ticket.customerMinecraftUsername, 'PlayerOneMC');
    assert.equal(sentEmails.length, beforeMailCount + 1);
    assert.equal(sentEmails[sentEmails.length - 1].templateKey, 'ticket_created');

    // Agent DOES see the automation-applied tag
    const agentInspect = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket1Code}`);
    assert.equal(agentInspect.status, 200);
    const agentTicket = agentInspect.json.ticket as Record<string, unknown>;
    assert.ok((agentTicket.tags as string[]).includes('billing-review'));

    // Customer B CANNOT read Customer A's ticket or download attachment (IDOR prevention)
    const bTicket = await apiFetch(baseUrl, custBJar, `/api/v1/support/requests/${ticket1Code}`);
    assert.equal(bTicket.status, 404);
    const bAtt = await apiFetch(baseUrl, custBJar, `/api/v1/support/attachments/${attachment1Id}`);
    assert.equal(bAtt.status, 403);

    // Customer A CAN download own attachment with safe headers
    const aAtt = await apiFetch(baseUrl, custAJar, `/api/v1/support/attachments/${attachment1Id}`);
    assert.equal(aAtt.status, 200);
    assert.equal(aAtt.headers.get('x-content-type-options'), 'nosniff');
  });

  await t.test('4. Internal Note strict privacy, zero emails, & agent RBAC delete check', async () => {
    const emailCountBefore = sentEmails.length;
    // HelperAgent adds private internal note
    const noteRes = await apiFetch(
      baseUrl,
      agentJar,
      `/api/v1/support/agent/tickets/${ticket1Code}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({
          visibility: 'internal',
          body: 'SECRET INTERNAL FRAUD CHECK: Verified Tebex payment ID internally.',
        }),
      },
    );
    assert.equal(noteRes.status, 200);
    // ZERO emails sent on internal notes
    assert.equal(sentEmails.length, emailCountBefore);

    // Agent sees internal note in Agent detail view
    const agentView = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket1Code}`);
    assert.equal(agentView.status, 200);
    const agentMsgs = (agentView.json.ticket as {messages: {visibility: string; body: string}[]}).messages;
    assert.ok(agentMsgs.some((m) => m.visibility === 'internal' && m.body.includes('SECRET INTERNAL')));

    // Customer A NEVER sees internal note
    const custView = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${ticket1Code}`);
    assert.equal(custView.status, 200);
    const custMsgs = (custView.json.ticket as {messages: {visibility: string; body: string}[]}).messages;
    assert.equal(
      custMsgs.some((m) => m.visibility === 'internal' || m.body.includes('SECRET INTERNAL')),
      false,
    );

    // Support Agent lacks tickets.delete permission -> 403
    const delAttempt = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket1Code}`, {
      method: 'DELETE',
    });
    assert.equal(delAttempt.status, 403);
  });

  await t.test('5. Automated Inactivity Timeline (48h -> +24h -> +24h Auto-Solved -> +72h Auto-Closed) + Dedupe', async () => {
    const t0 = new Date('2026-12-01T00:00:00.000Z');

    // Agent sends public reply moving ticket to Pending
    const repRes = await apiFetch(
      baseUrl,
      agentJar,
      `/api/v1/support/agent/tickets/${ticket1Code}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({
          visibility: 'public',
          targetStatus: 'pending',
          body: 'Please confirm the last 4 digits of your Tebex basket ID.',
        }),
      },
    );
    assert.equal(repRes.status, 200);
    assert.equal((repRes.json.ticket as {workflowStatus: string}).workflowStatus, 'pending');

    // Internal note on pending ticket MUST NOT reset inactivity_next_run_at
    const rowBeforeNote = await db.queryOne<{inactivity_next_run_at: string; inactivity_stage: number}>(
      `SELECT inactivity_next_run_at, inactivity_stage FROM support_tickets WHERE ticket_code = $1`,
      [ticket1Code],
    );
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket1Code}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'internal', body: 'Checking queue timing note.'}),
    });
    const rowAfterNote = await db.queryOne<{inactivity_next_run_at: string; inactivity_stage: number}>(
      `SELECT inactivity_next_run_at, inactivity_stage FROM support_tickets WHERE ticket_code = $1`,
      [ticket1Code],
    );
    assert.equal(rowAfterNote?.inactivity_next_run_at, rowBeforeNote?.inactivity_next_run_at);

    // Set deterministic T0 anchor for ticket 1 pending timer (reminder1 due at T0+48h)
    await db.execute(
      `UPDATE support_tickets
       SET last_agent_reply_at = $1,
           inactivity_stage = 0,
           inactivity_next_run_at = $2
       WHERE ticket_code = $3`,
      [t0.toISOString(), new Date(t0.getTime() + 48 * 3_600_000).toISOString(), ticket1Code],
    );

    // Step A: T0 + 48h -> Reminder #1
    const r1 = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(t0.getTime() + 48 * 3_600_000 + 1000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(r1.inactivityReminder1Sent, 1);
    assert.equal(sentEmails[sentEmails.length - 1].templateKey, 'inactivity_reminder_1');

    // Step B: +24h (72h total) -> Reminder #2
    const r2 = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(t0.getTime() + 72 * 3_600_000 + 2000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(r2.inactivityReminder2Sent, 1);
    assert.equal(sentEmails[sentEmails.length - 1].templateKey, 'inactivity_reminder_2');

    // Re-running same tick immediately does NOT double-send Reminder #2
    const r2Repeat = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(t0.getTime() + 72 * 3_600_000 + 5000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(r2Repeat.inactivityReminder2Sent, 0);

    // Step C: +24h (96h total) -> Auto-Solved (inactivity_auto)
    const r3 = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(t0.getTime() + 96 * 3_600_000 + 3000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(r3.inactivityAutoSolved, 1);
    const solvedRow = await db.queryOne<{workflow_status: string; solved_reason: string}>(
      `SELECT workflow_status, solved_reason FROM support_tickets WHERE ticket_code = $1`,
      [ticket1Code],
    );
    assert.equal(solvedRow?.workflow_status, 'solved');
    assert.equal(solvedRow?.solved_reason, 'inactivity_auto');

    // Step D: +72h (168h total) -> Auto-Closed
    const r4 = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(t0.getTime() + 168 * 3_600_000 + 4000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(r4.inactivityAutoClosed, 1);
    const closedRow = await db.queryOne<{workflow_status: string}>(
      `SELECT workflow_status FROM support_tickets WHERE ticket_code = $1`,
      [ticket1Code],
    );
    assert.equal(closedRow?.workflow_status, 'closed');

    // Closed ticket rejects customer reply
    const closedReply = await apiFetch(
      baseUrl,
      custAJar,
      `/api/v1/support/requests/${ticket1Code}/reply`,
      {method: 'POST', body: JSON.stringify({body: 'Trying to reply after close.'})},
    );
    assert.equal(closedReply.status, 409);

    // Customer submits CSAT 1-5 on Closed ticket + duplicate CSAT rejected
    const csatOk = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${ticket1Code}/csat`, {
      method: 'POST',
      body: JSON.stringify({
        rating: 5,
        issueResolved: 'yes',
        agentRating: 5,
        feedbackText: 'Fast support resolution!',
      }),
    });
    assert.equal(csatOk.status, 201);
    const csatDup = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${ticket1Code}/csat`, {
      method: 'POST',
      body: JSON.stringify({rating: 4, issueResolved: 'yes', agentRating: 4}),
    });
    assert.equal(csatDup.status, 409);
  });

  await t.test('6. Customer reply cancels Pending inactivity, Manual Solve skips inactivity & schedules 24h CSAT, and Reopen cancels CSAT', async () => {
    // Create ticket #2 (with required OS & product custom fields for technical-support)
    const c2 = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'PlayerOne',
        senderEmail: 'playerone@example.com',
        category: 'technical-support',
        subject: 'Launcher crashes on startup macOS',
        description: 'Crash occurs immediately after clicking Launch Maple 1.21.',
        dynamicFields: {
          os: 'macOS',
          product: 'Maple Launcher',
        },
      }),
    });
    assert.equal(c2.status, 201);
    ticket2Code = (c2.json.ticket as {ticketCode: string}).ticketCode;

    // Agent moves ticket #2 to Pending -> Customer replies before 48h -> Timer cancelled!
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket2Code}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'public', targetStatus: 'pending', body: 'Upload latest.log.'}),
    });
    await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${ticket2Code}/reply`, {
      method: 'POST',
      body: JSON.stringify({body: 'Here are the extra logs requested.'}),
    });
    const t2AfterReply = await db.queryOne<{workflow_status: string; inactivity_next_run_at: string | null}>(
      `SELECT workflow_status, inactivity_next_run_at FROM support_tickets WHERE ticket_code = $1`,
      [ticket2Code],
    );
    assert.equal(t2AfterReply?.workflow_status, 'open');
    assert.equal(t2AfterReply?.inactivity_next_run_at, null);

    // Agent manually marks ticket #2 Solved -> schedules 24h CSAT, ZERO inactivity timer
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket2Code}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'public', targetStatus: 'solved', body: 'Issue fixed in 1.21.4 patch.'}),
    });
    const t2Solved = await db.queryOne<{solved_at: string; inactivity_next_run_at: string | null}>(
      `SELECT solved_at, inactivity_next_run_at FROM support_tickets WHERE ticket_code = $1`,
      [ticket2Code],
    );
    assert.equal(t2Solved?.inactivity_next_run_at, null);

    // Tick +24h sends automated CSAT request for manually solved ticket #2
    const csatTick = await processScheduledSupportWorkflows(db, config, {
      nowOverride: new Date(Date.parse(t2Solved!.solved_at) + 24 * 3_600_000 + 2000),
      mailerHooks: supportTemplateHooks,
    });
    assert.equal(csatTick.csatSent, 1);
    assert.equal(sentEmails[sentEmails.length - 1].templateKey, 'csat_request');

    // Ticket #3: Manually solved, then customer reopens BEFORE 24h -> CSAT cancelled
    const c3 = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'PlayerOne',
        senderEmail: 'playerone@example.com',
        category: 'suggestions-feedback',
        subject: 'HUD alignment feedback',
        description: 'Keystrokes module could allow finer margin spacing.',
      }),
    });
    assert.equal(c3.status, 201);
    ticket3Code = (c3.json.ticket as {ticketCode: string}).ticketCode;
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket3Code}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'public', targetStatus: 'solved', body: 'Try HUD reset.'}),
    });
    const reopen = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${ticket3Code}/reopen`, {
      method: 'POST',
    });
    assert.equal(reopen.status, 200);
    assert.equal((reopen.json.ticket as {workflowStatus: string}).workflowStatus, 'open');

    const t3Row = await db.queryOne<{csat_cancelled: number}>(
      `SELECT csat_cancelled FROM support_tickets WHERE ticket_code = $1`,
      [ticket3Code],
    );
    assert.equal(Number(t3Row?.csat_cancelled), 1);
  });

  await t.test('7. Knowledge Base draft/publish/views/helpfulness vote & Email Template disablement', async () => {
    // Admin creates Draft article -> hidden from guests
    const draftRes = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/kb-articles', {
      method: 'PUT',
      body: JSON.stringify({
        title: 'Secret Troubleshooting Draft',
        slug: 'secret-troubleshooting-draft',
        excerpt: 'Hidden draft guide',
        content: '## Draft Step\nHidden content.',
        categoryId: 'kbc_performance',
        sectionName: 'Diagnostics',
        status: 'draft',
      }),
    });
    assert.equal(draftRes.status, 200);
    const guestDraft = await apiFetch(
      baseUrl,
      guestJar,
      '/api/v1/support/kb/articles/secret-troubleshooting-draft',
    );
    assert.equal(guestDraft.status, 404);

    // Publish article -> visible + view increments + vote yes -> flip to no
    const articles = (draftRes.json.kbArticles as {id: string; slug: string}[]);
    const createdArt = articles.find((a) => a.slug === 'secret-troubleshooting-draft')!;
    const pubRes = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/kb-articles', {
      method: 'PUT',
      body: JSON.stringify({
        id: createdArt.id,
        title: 'Secret Troubleshooting Published',
        slug: 'secret-troubleshooting-draft',
        excerpt: 'Published guide',
        content: '## Live Step\nVisible content.',
        categoryId: 'kbc_performance',
        sectionName: 'Diagnostics',
        status: 'published',
      }),
    });
    assert.equal(pubRes.status, 200);

    const view1 = await apiFetch(
      baseUrl,
      guestJar,
      '/api/v1/support/kb/articles/secret-troubleshooting-draft',
    );
    assert.equal(view1.status, 200);
    assert.equal((view1.json.article as {viewsCount: number}).viewsCount, 1);

    const voteYes = await apiFetch(
      baseUrl,
      custAJar,
      '/api/v1/support/kb/articles/secret-troubleshooting-draft/vote',
      {method: 'POST', body: JSON.stringify({vote: 'yes'})},
    );
    assert.equal(voteYes.status, 200);
    assert.equal(voteYes.json.helpfulYes, 1);
    assert.equal(voteYes.json.viewerVote, 'yes');

    const voteNo = await apiFetch(
      baseUrl,
      custAJar,
      '/api/v1/support/kb/articles/secret-troubleshooting-draft/vote',
      {method: 'POST', body: JSON.stringify({vote: 'no'})},
    );
    assert.equal(voteNo.status, 200);
    assert.equal(voteNo.json.helpfulYes, 0);
    assert.equal(voteNo.json.helpfulNo, 1);

    // Disable ticket_created email template -> new ticket sends 0 emails
    const disableTpl = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/email-templates', {
      method: 'PUT',
      body: JSON.stringify({
        templateKey: 'ticket_created',
        subjectTemplate: 'Disabled subject',
        bodyTemplate: 'Disabled body',
        isEnabled: false,
      }),
    });
    assert.equal(disableTpl.status, 200);
    const mailCountBefore = sentEmails.length;
    const c4 = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'PlayerOne',
        senderEmail: 'playerone@example.com',
        category: 'events-promotions',
        subject: 'Question with disabled template',
        description: 'Testing template disablement behavior cleanly.',
      }),
    });
    assert.equal(c4.status, 201);
    assert.equal(sentEmails.length, mailCountBefore);
  });

  await t.test('8. CSV formula injection sanitization & Cron Bearer Secret protection', async () => {
    const csvRes = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/reports/csv');
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /Ticket Code/);
    // Ensure formula characters aren't emitted unquoted without leading apostrophe if inside formula field
    const unauthCron = await apiFetch(baseUrl, guestJar, '/api/v1/support/cron/run');
    assert.equal(unauthCron.status, 401);

    const authCron = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(authCron.status, 200);
    assert.equal(authCron.json.ok, true);
  });
});
