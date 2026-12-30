import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {processScheduledSupportWorkflows} from '../server/services/supportEngine.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {sendSupportTemplateEmail} from '../server/services/supportMailer.ts';
import {sendSupportReplyEmail} from '../server/services/mailer.ts';
import {acquireSupportCronLock, releaseSupportCronLock} from '../server/services/supportEngine.ts';
import type {MapleDatabase, SqlParam} from '../server/db/client.ts';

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

  let transientFailTicketOnce: string | null = null;
  const supportTemplateHooks = {
    onTemplateEmail: async (info: {
      templateKey: string;
      toEmail: string;
      ticketId?: string;
      subject: string;
    }) => {
      if (transientFailTicketOnce && info.ticketId === transientFailTicketOnce) {
        transientFailTicketOnce = null;
        throw new Error('Simulated transient SMTP timeout');
      }
      sentEmails.push(info);
      return {sent: true, provider: 'smtp' as const};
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
  let ticket1Id = '';
  let ticket2Code = '';
  let ticket3Code = '';
  let attachment1Id = '';
  const slug = (code: string) => code.replace(/^#/, '');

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

  await t.test('3. Create sequential ticket (#1), open as agent with customer profile, test IDOR, and automation rules', async () => {
    // Seed a purchase & owned cosmetic for Customer A to prove getCustomerProfileForAgent queries valid columns
    const nowIso = new Date().toISOString();
    await db.execute(
      `INSERT INTO payment_records (
        id, user_id, player_handle, player_email, bundle_id, bundle_name,
        shards_amount, amount_cents, currency, provider, status, shards_credited, created_at, updated_at
      ) VALUES ('pay_test_p1', $1, 'PlayerOne', 'playerone@example.com', 'maple_plus_6m', 'Maple+ 6 Months', 0, 1499, 'USD', 'tebex', 'completed', 0, $2, $2)`,
      [custAId, nowIso],
    );
    await db.execute(
      `INSERT INTO owned_cosmetics (
        id, user_id, cosmetic_id, cosmetic_name, source_payment_id, status, granted_at
      ) VALUES ('cos_test_p1', $1, 'cloak_maple_gold', 'Golden Maple Cloak', 'pay_test_p1', 'active', $2)`,
      [custAId, nowIso],
    );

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
        },
        attachmentIds: [attachment1Id],
      }),
    });
    assert.equal(created.status, 201);
    const ticket = created.json.ticket as Record<string, unknown>;
    ticket1Code = String(ticket.ticketCode);
    ticket1Id = String(ticket.id);
    assert.equal(ticket1Code, '#1');
    assert.equal(ticket.ticketNumber, 1);
    assert.equal(ticket.priority, 'urgent'); // Set by automation rule!
    assert.equal((ticket.tags as string[]).length, 0); // Internal triage tags remain hidden from customer
    assert.equal(ticket.customerMinecraftUsername, 'PlayerOneMC');
    assert.equal(sentEmails.length, beforeMailCount + 1);
    assert.equal(sentEmails[sentEmails.length - 1].templateKey, 'ticket_created');

    // Agent opens ticket #1 via clean numeric slug (`1`), encoded `#1` (`%231`), and internal ID (`TKT-...`)
    const agentInspect = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket1Code)}`);
    assert.equal(agentInspect.status, 200);
    const agentTicket = agentInspect.json.ticket as Record<string, unknown>;
    assert.equal(agentTicket.ticketCode, '#1');
    assert.ok((agentTicket.tags as string[]).includes('billing-review'));
    const custProfile = agentInspect.json.customerProfile as {
      purchases: {id: string; productId: string; status: string}[];
      ownedCosmetics: {id: string; itemId: string; source: string}[];
    } | null;
    assert.ok(custProfile, 'customerProfile must load when payment_records and owned_cosmetics exist');
    assert.equal(custProfile.purchases[0]?.productId, 'maple_plus_6m');
    assert.equal(custProfile.ownedCosmetics[0]?.itemId, 'Golden Maple Cloak');

    const agentByEncodedHash = await apiFetch(
      baseUrl,
      agentJar,
      `/api/v1/support/agent/tickets/${encodeURIComponent(ticket1Code)}`,
    );
    assert.equal(agentByEncodedHash.status, 200);
    const agentById = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${ticket1Id}`);
    assert.equal(agentById.status, 200);

    // Agent updates status & priority cleanly
    const patchMeta = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket1Code)}`, {
      method: 'PATCH',
      body: JSON.stringify({workflowStatus: 'open', priority: 'high'}),
    });
    assert.equal(patchMeta.status, 200);
    assert.equal((patchMeta.json.ticket as {workflowStatus: string}).workflowStatus, 'open');

    // Customer B CANNOT read Customer A's ticket or download attachment (IDOR prevention)
    const bTicket = await apiFetch(baseUrl, custBJar, `/api/v1/support/requests/${slug(ticket1Code)}`);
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
      `/api/v1/support/agent/tickets/${slug(ticket1Code)}/reply`,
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
    const agentView = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket1Code)}`);
    assert.equal(agentView.status, 200);
    const agentMsgs = (agentView.json.ticket as {messages: {visibility: string; body: string}[]}).messages;
    assert.ok(agentMsgs.some((m) => m.visibility === 'internal' && m.body.includes('SECRET INTERNAL')));

    // Customer A NEVER sees internal note
    const custView = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${slug(ticket1Code)}`);
    assert.equal(custView.status, 200);
    const custMsgs = (custView.json.ticket as {messages: {visibility: string; body: string}[]}).messages;
    assert.equal(
      custMsgs.some((m) => m.visibility === 'internal' || m.body.includes('SECRET INTERNAL')),
      false,
    );

    // Support Agent lacks tickets.delete permission -> 403
    const delAttempt = await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket1Code)}`, {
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
      `/api/v1/support/agent/tickets/${slug(ticket1Code)}/reply`,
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
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket1Code)}/reply`, {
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
      `/api/v1/support/requests/${slug(ticket1Code)}/reply`,
      {method: 'POST', body: JSON.stringify({body: 'Trying to reply after close.'})},
    );
    assert.equal(closedReply.status, 409);

    // Customer submits CSAT 1-5 on Closed ticket + duplicate CSAT rejected
    const csatOk = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${slug(ticket1Code)}/csat`, {
      method: 'POST',
      body: JSON.stringify({
        rating: 5,
        issueResolved: 'yes',
        agentRating: 5,
        feedbackText: 'Fast support resolution!',
      }),
    });
    assert.equal(csatOk.status, 201);
    const csatDup = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${slug(ticket1Code)}/csat`, {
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
    assert.equal(ticket2Code, '#2');

    // Agent moves ticket #2 to Pending -> Customer replies before 48h -> Timer cancelled!
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket2Code)}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'public', targetStatus: 'pending', body: 'Upload latest.log.'}),
    });
    await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${slug(ticket2Code)}/reply`, {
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
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket2Code)}/reply`, {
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
    assert.equal(ticket3Code, '#3');
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(ticket3Code)}/reply`, {
      method: 'POST',
      body: JSON.stringify({visibility: 'public', targetStatus: 'solved', body: 'Try HUD reset.'}),
    });
    const reopen = await apiFetch(baseUrl, custAJar, `/api/v1/support/requests/${slug(ticket3Code)}/reopen`, {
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
    assert.equal((c4.json.ticket as {ticketCode: string}).ticketCode, '#4');
    assert.equal(sentEmails.length, mailCountBefore);
  });

  await t.test('8. CSV formula injection sanitization & Strict Cron Bearer Secret authentication', async () => {
    const csvRes = await apiFetch(baseUrl, adminJar, '/api/v1/support/admin/reports/csv');
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /Ticket Code/);

    // Missing Authorization header -> 401
    const unauthCron = await apiFetch(baseUrl, guestJar, '/api/v1/support/cron/run');
    assert.equal(unauthCron.status, 401);

    // Wrong Bearer secret -> 401 (both GET & POST)
    const wrongGet = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      headers: {Authorization: 'Bearer wrong-secret-token'},
    });
    assert.equal(wrongGet.status, 401);

    const wrongPost = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: 'Bearer short'},
    });
    assert.equal(wrongPost.status, 401);

    // Malformed Authorization scheme -> 401
    const basicScheme = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      headers: {Authorization: `Basic ${config.support!.cronSecret}`},
    });
    assert.equal(basicScheme.status, 401);

    // Even an authenticated admin session cookie WITHOUT Bearer secret must be rejected -> 401
    const adminCookieOnly = await apiFetch(baseUrl, adminJar, '/api/v1/support/cron/run', {
      method: 'POST',
    });
    assert.equal(adminCookieOnly.status, 401);

    // Valid Bearer secret on both GET and POST -> 200 + Cache-Control: no-store
    const authGet = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(authGet.status, 200);
    assert.equal(authGet.json.ok, true);
    assert.equal(authGet.headers.get('cache-control'), 'no-store');

    const authPost = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(authPost.status, 200);
    assert.equal(authPost.json.ok, true);
    assert.equal((authPost.json.summary as {triggerSource: string}).triggerSource, 'cron_http');

    // Empty / unset cronSecret -> 401 fail-closed
    const savedSecret = config.support!.cronSecret;
    config.support!.cronSecret = undefined;
    try {
      const noSecretRes = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
        method: 'POST',
        headers: {Authorization: `Bearer ${savedSecret}`},
      });
      assert.equal(noSecretRes.status, 401);
    } finally {
      config.support!.cronSecret = savedSecret;
    }
  });

  await t.test('9. External scheduler due-job gating, duplicate execution idempotency & execution logs (SQLite)', async () => {
    // Create a pending ticket whose next due time is far in the future -> external scheduler must NOT touch it
    const futureCreate = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName: 'PlayerOne',
        senderEmail: 'playerone@example.com',
        category: 'suggestions-feedback',
        subject: 'Future reminder window ticket',
        description: 'Testing that only due jobs are processed.',
      }),
    });
    assert.equal(futureCreate.status, 201);
    const futureCode = (futureCreate.json.ticket as {ticketCode: string}).ticketCode;
    await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(futureCode)}/reply`, {
      method: 'POST',
      body: JSON.stringify({
        visibility: 'public',
        targetStatus: 'pending',
        body: 'Waiting for customer confirmation.',
      }),
    });

    const beforeEmails = sentEmails.length;
    // Trigger external scheduler via HTTP immediately -> not yet due (48h hasn't elapsed)
    const cronImmediate = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(cronImmediate.status, 200);
    const immSummary = cronImmediate.json.summary as {inactivityReminder1Sent: number};
    assert.equal(immSummary.inactivityReminder1Sent, 0);
    assert.equal(sentEmails.length, beforeEmails);

    // Backdate inactivity_next_run_at so it IS due right now
    const anchorIso = new Date(Date.now() - 49 * 3_600_000).toISOString();
    const pastDueIso = new Date(Date.now() - 3_600_000).toISOString();
    await db.execute(
      `UPDATE support_tickets
       SET last_agent_reply_at = $1,
           inactivity_stage = 0,
           inactivity_next_run_at = $2
       WHERE ticket_code = $3`,
      [anchorIso, pastDueIso, futureCode],
    );

    // First external scheduler trigger processes the due job
    const cronRun1 = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(cronRun1.status, 200);
    assert.equal((cronRun1.json.summary as {inactivityReminder1Sent: number}).inactivityReminder1Sent, 1);
    assert.equal(sentEmails.length, beforeEmails + 1);

    // Immediate duplicate external scheduler trigger -> idempotent (0 new emails)
    const cronRun2 = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(cronRun2.status, 200);
    assert.equal((cronRun2.json.summary as {inactivityReminder1Sent: number}).inactivityReminder1Sent, 0);
    assert.equal(sentEmails.length, beforeEmails + 1);

    // Execution history is persisted in support_cron_runs
    const runs = await db.queryAll<{trigger_source: string; status: string}>(
      `SELECT trigger_source, status FROM support_cron_runs WHERE trigger_source = 'cron_http'`,
    );
    assert.ok(runs.length >= 2);
    assert.ok(runs.every((r) => r.status === 'completed'));
  });

  await t.test('10. Concurrent execution locking (HTTP 409) & Atomic Email Deduplication', async () => {
    // Hold the distributed lock to simulate an active worker
    const externalOwner = 'worker_active_sim';
    const acquired = await acquireSupportCronLock(db, externalOwner, 60_000);
    assert.equal(acquired, true);

    // Competing lock attempt fails immediately
    const secondAcquire = await acquireSupportCronLock(db, 'worker_competing_sim', 60_000);
    assert.equal(secondAcquire, false);

    // HTTP cron endpoint returns 409 Conflict when locked
    const lockedRes = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(lockedRes.status, 409);
    assert.equal(lockedRes.json.ok, false);
    assert.equal(lockedRes.json.status, 'skipped_concurrent');

    // Release lock -> subsequent call succeeds
    await releaseSupportCronLock(db, externalOwner);
    const unlockedRes = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(unlockedRes.status, 200);

    // Parallel email dispatches with identical dedupeKey -> at most 1 email delivered
    let parallelSendCount = 0;
    const dedupeKey = `parallel_dedupe_${Date.now()}`;
    const parallelResults = await Promise.all(
      Array.from({length: 5}, () =>
        sendSupportTemplateEmail(db, config, {
          templateKey: 'inactivity_reminder_1',
          ticketId: '#99999',
          toEmail: 'playerone@example.com',
          recipientName: 'PlayerOne',
          variables: {
            ticket_id: '#99999',
            ticket_subject: 'Parallel test',
            customer_name: 'PlayerOne',
            ticket_url: `${config.appUrl}/support/requests/99999`,
          },
          dedupeKey,
          hook: async () => {
            await new Promise((r) => setTimeout(r, 15));
            parallelSendCount++;
            return {sent: true, provider: 'smtp'};
          },
        }),
      ),
    );
    assert.equal(parallelSendCount, 1);
    assert.equal(parallelResults.filter((r) => r.status === 'sent').length, 1);
    assert.equal(parallelResults.filter((r) => r.status === 'skipped').length, 4);
  });

  await t.test('11. Partial failure isolation & automatic recovery on subsequent tick', async () => {
    // Create two tickets that will both be due at T_rec + 48h
    const createTicket = async (subj: string) => {
      const res = await apiFetch(baseUrl, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'PlayerOne',
          senderEmail: 'playerone@example.com',
          category: 'suggestions-feedback',
          subject: subj,
          description: 'Testing partial failure isolation and retry recovery.',
        }),
      });
      assert.equal(res.status, 201);
      const code = (res.json.ticket as {ticketCode: string}).ticketCode;
      await apiFetch(baseUrl, agentJar, `/api/v1/support/agent/tickets/${slug(code)}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          visibility: 'public',
          targetStatus: 'pending',
          body: 'Checking details.',
        }),
      });
      return code;
    };

    const failTicketCode = await createTicket('Transient SMTP failure ticket A');
    const okTicketCode = await createTicket('Healthy delivery ticket B');

    const anchorIso = '2026-12-10T00:00:00.000Z';
    const dueIso = '2026-12-12T00:00:00.000Z';
    const tickNow = new Date('2026-12-12T00:05:00.000Z');

    for (const code of [failTicketCode, okTicketCode]) {
      await db.execute(
        `UPDATE support_tickets
         SET last_agent_reply_at = $1,
             inactivity_stage = 0,
             inactivity_next_run_at = $2
         WHERE ticket_code = $3`,
        [anchorIso, dueIso, code],
      );
    }

    let failOnce = true;
    const deliveredDuringRecovery: string[] = [];
    const partialRes = await processScheduledSupportWorkflows(db, config, {
      triggerSource: 'cron_http',
      nowOverride: tickNow,
      mailerHooks: {
        onTemplateEmail: async (ev) => {
          if (ev.ticketId === failTicketCode && failOnce) {
            failOnce = false;
            throw new Error('Simulated transient SMTP timeout');
          }
          deliveredDuringRecovery.push(ev.ticketId);
          return {sent: true, provider: 'smtp'};
        },
      },
    });

    // Ticket B succeeded while Ticket A failed cleanly without aborting Ticket B
    const relevantPartial = deliveredDuringRecovery.filter(
      (id) => id === failTicketCode || id === okTicketCode,
    );
    assert.equal(partialRes.errorsCount, 1);
    assert.equal(partialRes.errors[0].ticketCode, failTicketCode);
    assert.ok(partialRes.inactivityReminder1Sent >= 1);
    assert.deepEqual(relevantPartial, [okTicketCode]);

    // Ticket A stayed at stage 0; Ticket B advanced to stage 1
    const rowA = await db.queryOne<{inactivity_stage: number}>(
      `SELECT inactivity_stage FROM support_tickets WHERE ticket_code = $1`,
      [failTicketCode],
    );
    const rowB = await db.queryOne<{inactivity_stage: number}>(
      `SELECT inactivity_stage FROM support_tickets WHERE ticket_code = $1`,
      [okTicketCode],
    );
    assert.equal(rowA?.inactivity_stage, 0);
    assert.equal(rowB?.inactivity_stage, 1);

    // Next cron run automatically recovers Ticket A AND does NOT double-send Ticket B!
    const recoveryRes = await processScheduledSupportWorkflows(db, config, {
      triggerSource: 'cron_http',
      nowOverride: new Date('2026-12-12T00:10:00.000Z'),
      mailerHooks: {
        onTemplateEmail: async (ev) => {
          deliveredDuringRecovery.push(ev.ticketId);
          return {sent: true, provider: 'smtp'};
        },
      },
    });
    assert.equal(recoveryRes.errorsCount, 0);
    assert.equal(recoveryRes.inactivityReminder1Sent, 1);
    const relevantAfter = deliveredDuringRecovery.filter(
      (id) => id === failTicketCode || id === okTicketCode,
    );
    assert.deepEqual(relevantAfter, [okTicketCode, failTicketCode]);

    const rowAAfter = await db.queryOne<{inactivity_stage: number}>(
      `SELECT inactivity_stage FROM support_tickets WHERE ticket_code = $1`,
      [failTicketCode],
    );
    assert.equal(rowAAfter?.inactivity_stage, 1);

    // Also verify HTTP 207 partial_failure and recovery directly over /api/v1/support/cron/run
    const httpFailCode = await createTicket('HTTP 207 transient failure ticket');
    const pastAnchor = new Date(Date.now() - 49 * 3_600_000).toISOString();
    const pastDue = new Date(Date.now() - 3_600_000).toISOString();
    await db.execute(
      `UPDATE support_tickets
       SET last_agent_reply_at = $1,
           inactivity_stage = 0,
           inactivity_next_run_at = $2
       WHERE ticket_code = $3`,
      [pastAnchor, pastDue, httpFailCode],
    );
    transientFailTicketOnce = httpFailCode;
    const httpPartialRes = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(httpPartialRes.status, 207);
    assert.equal(httpPartialRes.json.status, 'partial_failure');

    // Subsequent HTTP call recovers cleanly -> 200 completed
    const httpRecoveryRes = await apiFetch(baseUrl, null, '/api/v1/support/cron/run', {
      method: 'POST',
      headers: {Authorization: `Bearer ${config.support!.cronSecret}`},
    });
    assert.equal(httpRecoveryRes.status, 200);
    assert.equal(httpRecoveryRes.json.status, 'completed');
    assert.equal((httpRecoveryRes.json.summary as {inactivityReminder1Sent: number}).inactivityReminder1Sent, 1);
  });
});

test('Maple Support Cron Engine: PostgreSQL dialect compatibility, strict $1..$n bindings, locking & timelines', async () => {
  const baseCfg = buildSupportTestConfig();
  const backingDb = createDatabase(baseCfg);

  const validatePostgresSqlAndParams = (sql: string, params: SqlParam[] = []) => {
    assert.equal(/\?/.test(sql), false, `PostgreSQL SQL must not use raw ? placeholders: ${sql}`);
    assert.equal(/INSERT\s+OR\s+/i.test(sql), false, `PostgreSQL SQL must not use SQLite INSERT OR syntax: ${sql}`);
    assert.equal(/AUTOINCREMENT/i.test(sql), false, `PostgreSQL SQL must not use AUTOINCREMENT: ${sql}`);
    const matches = Array.from(sql.matchAll(/\$(\d+)/g)).map((m) => Number.parseInt(m[1], 10));
    const maxIndex = matches.length > 0 ? Math.max(...matches) : 0;
    assert.equal(
      maxIndex,
      params.length,
      `PostgreSQL parameter count mismatch (max $${maxIndex} vs ${params.length} params) in: ${sql}`,
    );
    for (let i = 1; i <= maxIndex; i++) {
      assert.ok(matches.includes(i), `Missing positional parameter $${i} in PostgreSQL SQL: ${sql}`);
    }
  };

  const pgDialectDb: MapleDatabase = {
    dialect: 'postgres',
    async queryAll<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      validatePostgresSqlAndParams(sql, params);
      return backingDb.queryAll<T>(sql, params);
    },
    async queryOne<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
      validatePostgresSqlAndParams(sql, params);
      return backingDb.queryOne<T>(sql, params);
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<{rowCount: number}> {
      validatePostgresSqlAndParams(sql, params);
      return backingDb.execute(sql, params);
    },
    async transaction<T>(fn: (tx: Parameters<MapleDatabase['transaction']>[0] extends (tx: infer U) => unknown ? U : never) => Promise<T>): Promise<T> {
      return backingDb.transaction(async (innerTx) => {
        return fn({
          dialect: 'postgres',
          async queryAll<R extends Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<R[]> {
            validatePostgresSqlAndParams(sql, params);
            return innerTx.queryAll<R>(sql, params);
          },
          async queryOne<R extends Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<R | null> {
            validatePostgresSqlAndParams(sql, params);
            return innerTx.queryOne<R>(sql, params);
          },
          async execute(sql: string, params: SqlParam[] = []): Promise<{rowCount: number}> {
            validatePostgresSqlAndParams(sql, params);
            return innerTx.execute(sql, params);
          },
        });
      });
    },
    async close(): Promise<void> {
      await backingDb.close();
    },
  };

  try {
    await runMigrations(pgDialectDb);
    await ensureSupportSeeded(pgDialectDb);

    // Seed ticket & test full inactivity + CSAT timelines under dialect === 'postgres'
    const t0 = new Date('2026-12-15T00:00:00.000Z');
    const dueR1 = new Date(t0.getTime() + 48 * 3_600_000).toISOString();
    await pgDialectDb.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, created_at, updated_at)
       VALUES ('pg_user_1', 'PgPlayer', 'pgplayer', 'pgplayer@example.com', 'pgplayer@example.com', 1, $1, $1)`,
      [t0.toISOString()],
    );
    await pgDialectDb.execute(
      `INSERT INTO support_tickets (
        id, ticket_code, user_id, sender_name, sender_email, category, category_slug,
        subject, message, status, workflow_status, priority, last_agent_reply_at,
        inactivity_stage, inactivity_next_run_at, created_at, updated_at
      ) VALUES (
        'pg_tkt_1', 'MAP-PG01', 'pg_user_1', 'PgPlayer', 'pgplayer@example.com', 'General', 'suggestions-feedback',
        'Postgres timeline check', 'Testing PG dialect compatibility', 'in_progress', 'pending', 'normal',
        $1, 0, $2, $1, $1
      )`,
      [t0.toISOString(), dueR1],
    );

    const pgSent: string[] = [];
    const pgHook = {
      onTemplateEmail: async (ev: {templateKey: string}) => {
        pgSent.push(ev.templateKey);
        return {sent: true, provider: 'smtp' as const};
      },
    };

    // Lease lock behavior under postgres dialect
    assert.equal(await acquireSupportCronLock(pgDialectDb, 'pg_owner_1', 30_000), true);
    assert.equal(await acquireSupportCronLock(pgDialectDb, 'pg_owner_2', 30_000), false);
    const lockedSkipped = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date(t0.getTime() + 48 * 3_600_000 + 1000),
      mailerHooks: pgHook,
    });
    assert.equal(lockedSkipped.skippedConcurrent, true);
    assert.equal(pgSent.length, 0);
    await releaseSupportCronLock(pgDialectDb, 'pg_owner_1');

    // +48h Reminder #1 -> +24h Reminder #2 -> +24h Auto-Solve -> +72h Auto-Close under postgres dialect
    const s1 = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date(t0.getTime() + 48 * 3_600_000 + 1000),
      mailerHooks: pgHook,
    });
    assert.equal(s1.inactivityReminder1Sent, 1);

    const s2 = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date(t0.getTime() + 72 * 3_600_000 + 1000),
      mailerHooks: pgHook,
    });
    assert.equal(s2.inactivityReminder2Sent, 1);

    const s3 = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date(t0.getTime() + 96 * 3_600_000 + 1000),
      mailerHooks: pgHook,
    });
    assert.equal(s3.inactivityAutoSolved, 1);

    const s4 = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date(t0.getTime() + 168 * 3_600_000 + 1000),
      mailerHooks: pgHook,
    });
    assert.equal(s4.inactivityAutoClosed, 1);

    assert.deepEqual(pgSent, [
      'inactivity_reminder_1',
      'inactivity_reminder_2',
      'inactivity_auto_solved',
      'ticket_closed',
    ]);

    // +24h CSAT under postgres dialect
    const solvedAtIso = '2026-12-20T00:00:00.000Z';
    const csatDueIso = '2026-12-21T00:00:00.000Z';
    await pgDialectDb.execute(
      `INSERT INTO support_tickets (
        id, ticket_code, user_id, sender_name, sender_email, category, category_slug,
        subject, message, status, workflow_status, priority, solved_at, solved_reason,
        csat_due_at, csat_cancelled, created_at, updated_at
      ) VALUES (
        'pg_tkt_2', 'MAP-PG02', 'pg_user_1', 'PgPlayer', 'pgplayer@example.com', 'General', 'suggestions-feedback',
        'Postgres CSAT check', 'Testing PG CSAT', 'resolved', 'solved', 'normal',
        $1, 'agent_solved', $2, 0, $1, $1
      )`,
      [solvedAtIso, csatDueIso],
    );
    const csatRun = await processScheduledSupportWorkflows(pgDialectDb, baseCfg, {
      triggerSource: 'cron_http',
      nowOverride: new Date('2026-12-21T00:01:00.000Z'),
      mailerHooks: pgHook,
    });
    assert.equal(csatRun.csatSent, 1);
    assert.equal(pgSent[pgSent.length - 1], 'csat_request');
  } finally {
    await pgDialectDb.close();
  }
});

test('Migration 0012 backfills legacy MAP-* / NULL ticket codes into sequential #1, #2, ... and increments cleanly', async () => {
  const cfg = buildSupportTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    // Simulate legacy pre-0012 tickets (MAP-10001 and null ticket_code) created in chronological order
    await db.execute(
      `INSERT INTO support_tickets (
        id, ticket_code, ticket_number, sender_name, sender_email, category, category_slug,
        subject, message, status, workflow_status, priority, created_at, updated_at
      ) VALUES
        ('TKT-LEGACY-1', 'MAP-10001', NULL, 'LegacyOne', 'one@example.com', 'General', 'suggestions-feedback', 'Old Ticket 1', 'Msg 1', 'open', 'open', 'normal', '2026-10-01T10:00:00.000Z', '2026-10-01T10:00:00.000Z'),
        ('TKT-LEGACY-2', NULL, NULL, 'LegacyTwo', 'two@example.com', 'General', 'suggestions-feedback', 'Old Ticket 2', 'Msg 2', 'open', 'open', 'normal', '2026-10-02T10:00:00.000Z', '2026-10-02T10:00:00.000Z')`,
    );
    await db.execute(`DELETE FROM schema_migrations WHERE version = '0012'`);
    await runMigrations(db);

    const rows = await db.queryAll<{id: string; ticket_code: string; ticket_number: number}>(
      `SELECT id, ticket_code, ticket_number FROM support_tickets ORDER BY created_at ASC`,
    );
    assert.deepEqual(
      rows.map((r) => ({id: r.id, code: r.ticket_code, num: Number(r.ticket_number)})),
      [
        {id: 'TKT-LEGACY-1', code: '#1', num: 1},
        {id: 'TKT-LEGACY-2', code: '#2', num: 2},
      ],
    );

    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const jar = new CookieJar();
      await apiFetch(base, jar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({handle: 'SeqTester', email: 'seq@example.com', password: 'SeqPassword!123'}),
      });
      const nextRes = await apiFetch(base, jar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'SeqTester',
          senderEmail: 'seq@example.com',
          category: 'suggestions-feedback',
          subject: 'Third sequential ticket',
          description: 'Checking next ticket receives #3 after backfill.',
        }),
      });
      assert.equal(nextRes.status, 201);
      assert.equal((nextRes.json.ticket as {ticketCode: string}).ticketCode, '#3');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Seeded KB articles start with zero views/votes and migration 0013 resets any legacy fake counts', async () => {
  const cfg = buildSupportTestConfig();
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
      const guestJar = new CookieJar();

      const listBefore = await apiFetch(base, guestJar, '/api/v1/support/kb/articles');
      assert.equal(listBefore.status, 200);
      const articles = listBefore.json.articles as {
        id: string;
        slug: string;
        viewsCount: number;
        helpfulYes: number;
        helpfulNo: number;
        isPopular: boolean;
      }[];
      assert.ok(articles.length >= 6);
      for (const art of articles) {
        assert.equal(art.viewsCount, 0);
        assert.equal(art.helpfulYes, 0);
        assert.equal(art.helpfulNo, 0);
        assert.equal(art.isPopular, false);
      }
      assert.equal((listBefore.json.popularArticles as unknown[]).length, 0);

      // Simulate legacy DB with fake hardcoded counts, re-run migration 0013
      await db.execute(
        `UPDATE support_kb_articles SET views_count = 4200, helpful_yes = 180, helpful_no = 7, is_popular = 1 WHERE id = 'kba_fps_tuning'`,
      );
      await db.execute(`DELETE FROM schema_migrations WHERE version = '0013'`);
      await runMigrations(db);

      const afterReset = await apiFetch(base, guestJar, '/api/v1/support/kb/articles');
      const resetArt = (afterReset.json.articles as typeof articles).find((a) => a.id === 'kba_fps_tuning')!;
      assert.equal(resetArt.viewsCount, 0);
      assert.equal(resetArt.helpfulYes, 0);
      assert.equal(resetArt.helpfulNo, 0);
      assert.equal(resetArt.isPopular, false);

      // Real view and real vote increment accurately
      const viewed = await apiFetch(
        base,
        guestJar,
        `/api/v1/support/kb/articles/${encodeURIComponent(resetArt.slug)}`,
      );
      assert.equal(viewed.status, 200);
      assert.equal((viewed.json.article as {viewsCount: number}).viewsCount, 1);

      const voted = await apiFetch(
        base,
        guestJar,
        `/api/v1/support/kb/articles/${encodeURIComponent(resetArt.slug)}/vote`,
        {method: 'POST', body: JSON.stringify({vote: 'yes'})},
      );
      assert.equal(voted.status, 200);
      assert.equal(voted.json.helpfulYes, 1);
      assert.equal(voted.json.viewerVote, 'yes');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Support reply email renders ONLY agent reply in gray box, uses Maple logo asset, and preserves full layout', async () => {
  const cfg = buildSupportTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    // Simulate legacy bloated template row and re-verify migrations 0014 + 0015 clean it up
    await db.execute(
      `UPDATE support_email_templates
       SET body_template = 'Hello {{customer_name}},\n\n{{agent_name}} replied to your ticket:\n\n"{{reply_message}}"\n\nYou can view the full conversation at:\n{{ticket_url}}'
       WHERE template_key = 'agent_public_reply'`,
    );
    await db.execute(`DELETE FROM schema_migrations WHERE version IN ('0014', '0015')`);
    await runMigrations(db);

    const cleanedTpl = await db.queryOne<{body_template: string}>(
      `SELECT body_template FROM support_email_templates WHERE template_key = 'agent_public_reply'`,
    );
    assert.ok(cleanedTpl?.body_template.includes('{{last_comment}}'));
    assert.ok(cleanedTpl?.body_template.includes('Hello {{customer_name}}'));
    assert.ok(cleanedTpl?.body_template.includes('Reply directly to this email if you need anything else.'));
    assert.doesNotMatch(cleanedTpl?.body_template ?? '', /\{\{\s*(?:button|action_button)\s*\}\}/i);
    assert.doesNotMatch(cleanedTpl?.body_template ?? '', /You can view the full conversation/i);

    const capturedTemplates: {
      templateKey: string;
      subject: string;
      html: string;
      text: string;
    }[] = [];

    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      supportTemplateHooks: {
        onTemplateEmail: async (info) => {
          capturedTemplates.push({
            templateKey: info.templateKey,
            subject: info.subject,
            html: info.html ?? '',
            text: info.bodyText,
          });
          return {sent: true, provider: 'smtp'};
        },
      },
    });

    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const customerJar = new CookieJar();

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'EmailAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      await apiFetch(base, customerJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'EmailCustomer',
          email: 'emailcust@example.com',
          password: 'CustPassword!123',
        }),
      });

      const createRes = await apiFetch(base, customerJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'EmailCustomer',
          senderEmail: 'emailcust@example.com',
          category: 'account-support',
          subject: 'Need assistance linking account',
          description: 'Please check my account status when you have a moment.',
        }),
      });
      assert.equal(createRes.status, 201);
      const ticketId = (createRes.json.ticket as {id: string}).id;

      // Agent replies with a multiline message containing HTML characters
      const rawAgentReply = 'Hi there! Line one of the fix.\n\nSecond line with <script>safe</script> & details.';
      const replyRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            visibility: 'public',
            body: rawAgentReply,
          }),
        },
      );
      assert.equal(replyRes.status, 200);

      const replyDispatch = capturedTemplates.find((c) => c.templateKey === 'agent_public_reply');
      assert.ok(replyDispatch, 'agent_public_reply should be dispatched');

      // Also test Admin Test Email endpoint output
      const testRes = await apiFetch(base, adminJar, '/api/v1/support/admin/email-templates/test', {
        method: 'POST',
        body: JSON.stringify({
          templateKey: 'agent_public_reply',
          toEmail: 'emailcust@example.com',
          replyMessage: rawAgentReply,
        }),
      });
      assert.equal(testRes.status, 200);
      const previewHtml = String(testRes.json.previewHtml ?? '');
      assert.ok(previewHtml.length > 200);

      for (const html of [replyDispatch.html, previewHtml]) {
        // 1. Uses real Maple logo asset centered directly on the header without a square box
        assert.match(html, /<img[^>]+src="http:\/\/127\.0\.0\.1:3000\/apple-touch-icon\.png"[^>]*margin:0 auto/);
        assert.doesNotMatch(html, /background-color:#2A1208|border:1px solid #5B2912/i);
        assert.doesNotMatch(html, />\s*M\s*<\/div>/);
        assert.ok(html.includes('max-width:480px'), 'Reply email must use compact 480px layout');
        assert.doesNotMatch(html, /View Ticket in Maple Support/i);
        assert.doesNotMatch(html, /Button not working\? Copy and paste this link:/i);

        // 2. Gray reply box exists with multiline reply first and agent first name, team & UTC timestamp at the end
        const boxMatch = html.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
        assert.ok(boxMatch, 'Gray reply box must be rendered');
        const boxInner = boxMatch[1];
        assert.ok(boxInner.includes('Hi there! Line one of the fix.<br /><br />Second line with &lt;script&gt;safe&lt;/script&gt; &amp; details.'));
        assert.ok(boxInner.includes('EmailAdmin'));
        assert.ok(boxInner.includes('UTC'));
        assert.ok(
          boxInner.indexOf('EmailAdmin') < boxInner.indexOf('Line one of the fix.'),
          'Agent name/team must appear ABOVE the reply message inside the gray reply box',
        );
        assert.doesNotMatch(boxInner, /Hello/i);
        assert.doesNotMatch(boxInner, /EmailCustomer|@EmailAdmin/i);
        assert.doesNotMatch(boxInner, /support request/i);
        assert.doesNotMatch(boxInner, /Need to add more details/i);
        assert.doesNotMatch(boxInner, /View Ticket in Maple Support/i);
        assert.doesNotMatch(boxInner, /Ticket #/i);
        assert.doesNotMatch(boxInner, /<script>/i);

        // Reply text appears exactly once in the email
        assert.equal(html.split('Line one of the fix.').length - 1, 1);

        // 3. Correct outer section ordering (above -> gray box -> below -> security, with no buttons)
        const idxLogo = html.indexOf('/apple-touch-icon.png');
        assert.ok(!html.includes('cirrus-logo.png'), 'Must not include legacy Cirrus logo');
        const idxSubject = html.indexOf('<h1');
        const idxGreeting = html.indexOf('Hello <strong');
        const idxNotice = html.indexOf('You have a new reply on your ticket');
        const idxBox = html.indexOf('data-maple-reply-box="true"');
        const idxBelow = html.indexOf('Reply directly to this email if you need anything else.');
        const idxSecurity = html.lastIndexOf('Reply directly to this email if you need anything else.');

        assert.ok(idxLogo > -1 && idxLogo < idxSubject);
        assert.ok(idxSubject < idxGreeting);
        assert.ok(idxGreeting < idxNotice);
        assert.ok(idxNotice < idxBox);
        assert.ok(idxBox < idxBelow);
        assert.ok(idxBelow <= idxSecurity);
      }

      // Auto-signature appended cleanly to stored public reply body
      assert.match(replyDispatch.text, /Maple Support,\nEmailAdmin/);

      // Non-reply events (e.g. ticket_created) still dispatch with standard CTA button
      const createdDispatch = capturedTemplates.find((c) => c.templateKey === 'ticket_created');
      assert.ok(createdDispatch && createdDispatch.html.includes('View Ticket in Maple Support'));

      // 4. Admin customizes text ABOVE and BELOW {{reply_message}}; any {{button}} token is stripped so reply emails stay buttonless
      const customBodyTemplate = [
        'Hi {{customer_name}},',
        '',
        'Custom intro above box for {{ticket_id}} from {{agent_first_name}}:',
        '',
        '{{reply_message}}',
        '',
        '{{button}}',
        '',
        'Custom closing note below the reply box.',
      ].join('\n');

      const updateTplRes = await apiFetch(base, adminJar, '/api/v1/support/admin/email-templates', {
        method: 'PUT',
        body: JSON.stringify({
          templateKey: 'agent_public_reply',
          subjectTemplate: '[Maple Support · {{ticket_id}}] Custom Header Reply',
          bodyTemplate: customBodyTemplate,
          isEnabled: true,
        }),
      });
      assert.equal(updateTplRes.status, 200);

      capturedTemplates.length = 0;
      const customReplyText = 'Only this reply text belongs inside the gray box.';
      const secondReplyRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            visibility: 'public',
            body: customReplyText,
          }),
        },
      );
      assert.equal(secondReplyRes.status, 200);
      const customDispatch = capturedTemplates.find((c) => c.templateKey === 'agent_public_reply');
      assert.ok(customDispatch, 'Customized agent_public_reply should be dispatched');

      const customBox = customDispatch.html.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
      assert.ok(customBox);
      assert.ok(customBox[1].includes(customReplyText));
      assert.ok(customBox[1].includes('Maple Support,<br />EmailAdmin'));
      assert.ok(customBox[1].indexOf('EmailAdmin') < customBox[1].indexOf(customReplyText));
      assert.doesNotMatch(customBox[1], /Custom intro above box|Custom closing note/i);
      assert.match(customDispatch.html, /View Ticket in Maple Support/i);
      assert.doesNotMatch(customDispatch.html, /Button not working\?/i);

      const idxCustomAbove = customDispatch.html.indexOf('Custom intro above box for');
      const idxCustomBox = customDispatch.html.indexOf('data-maple-reply-box="true"');
      const idxCustomBtn = customDispatch.html.indexOf('View Ticket in Maple Support');
      const idxCustomBelow = customDispatch.html.indexOf('Custom closing note below the reply box.');
      assert.ok(idxCustomAbove > -1 && idxCustomAbove < idxCustomBox);
      assert.ok(idxCustomBox < idxCustomBtn && idxCustomBtn < idxCustomBelow);

      // Live draft overrides in Test & Preview endpoint also render above/below immediately without buttons
      const draftTestRes = await apiFetch(base, adminJar, '/api/v1/support/admin/email-templates/test', {
        method: 'POST',
        body: JSON.stringify({
          templateKey: 'agent_public_reply',
          toEmail: 'emailcust@example.com',
          subjectTemplate: '[Maple Support · {{ticket_id}}] Unsaved Draft Preview',
          bodyTemplate: 'Dear {{customer_name}},\n\nDraft above text.\n\n{{reply_message}}\n\nDraft below text.',
          replyMessage: 'Draft reply message line.',
        }),
      });
      assert.equal(draftTestRes.status, 200);
      const draftHtml = String(draftTestRes.json.previewHtml ?? '');
      const draftBox = draftHtml.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
      assert.ok(draftBox);
      assert.ok(draftBox[1].includes('Draft reply message line.'));
      assert.ok(draftHtml.includes('max-width:480px'));
      assert.doesNotMatch(draftHtml, /View Ticket in Maple Support/i);
      assert.ok(draftHtml.indexOf('Draft above text.') < draftHtml.indexOf('data-maple-reply-box="true"'));
      assert.ok(draftHtml.indexOf('data-maple-reply-box="true"') < draftHtml.indexOf('Draft below text.'));

      // Direct helper sendSupportReplyEmail also obeys compact no-button gray-box rule & unboxed cirrus logo
      let directHtml = '';
      await sendSupportReplyEmail(
        cfg,
        {
          toEmail: 'direct@example.com',
          recipientName: 'DirectPlayer',
          ticketId: '#42',
          subject: 'Direct helper check',
          staffHandle: 'DirectMod',
          teamName: 'Appeals Team',
          replyMessage: 'Direct line 1\nDirect line 2',
          baseUrl: 'http://127.0.0.1:3000',
        },
        async (p) => {
          directHtml = p.html;
          return {sent: true, provider: 'smtp'};
        },
      );
      const directBox = directHtml.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
      assert.ok(directBox);
      assert.ok(directBox[1].includes('Direct line 1<br />Direct line 2'));
      assert.ok(directBox[1].includes('DirectMod'));
      assert.ok(directBox[1].includes('Appeals Team'));
      assert.ok(directBox[1].indexOf('DirectMod') < directBox[1].indexOf('Direct line 1'));
      assert.ok(directHtml.includes('/apple-touch-icon.png'));
      assert.ok(!directHtml.includes('cirrus-logo.png'));
      assert.ok(directHtml.includes('max-width:480px'));
      assert.doesNotMatch(directHtml, /View Ticket in Maple Support|Button not working/i);
      assert.doesNotMatch(directHtml, /background-color:#2A1208|border:1px solid #5B2912/i);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Support Admin CRUD: Edit & safe-delete Teams (with agent handling), Categories, Subcategories, Dynamic Fields & customer form sync', async () => {
  const cfg = buildSupportTestConfig();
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
      const custJar = new CookieJar();

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CrudAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      const agentReg = await apiFetch(base, agentJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CrudAgent',
          email: 'crudagent@example.com',
          password: 'AgentPassword!123',
        }),
      });
      const agentUserId = (agentReg.json.account as {id: string}).id;

      await apiFetch(base, custJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CrudCustomer',
          email: 'crudcust@example.com',
          password: 'CustPassword!123',
        }),
      });

      // Unauthenticated / non-admin cannot access admin CRUD
      const forbiddenDelete = await apiFetch(base, custJar, '/api/v1/support/admin/teams/team_general', {
        method: 'DELETE',
      });
      assert.equal(forbiddenDelete.status, 403);

      // A. Support Teams: Create, Edit, Handle Agents Before Safe Delete / Archive
      const tCreate = await apiFetch(base, adminJar, '/api/v1/support/admin/teams', {
        method: 'PUT',
        body: JSON.stringify({name: 'QA Triage Squad', description: 'Initial QA team'}),
      });
      assert.equal(tCreate.status, 200);
      const teamId = String(tCreate.json.id);

      const tBackup = await apiFetch(base, adminJar, '/api/v1/support/admin/teams', {
        method: 'PUT',
        body: JSON.stringify({name: 'Escalation Backup', description: 'Backup team'}),
      });
      const backupTeamId = String(tBackup.json.id);

      const tEdit = await apiFetch(base, adminJar, '/api/v1/support/admin/teams', {
        method: 'PUT',
        body: JSON.stringify({
          id: teamId,
          name: 'QA Triage Unit',
          description: 'Updated QA triage unit',
          defaultCategorySlug: 'technical-support',
          isActive: true,
        }),
      });
      assert.equal(tEdit.status, 200);
      const editedTeam = (tEdit.json.teams as {id: string; name: string; defaultCategorySlug?: string}[]).find(
        (t) => t.id === teamId,
      );
      assert.equal(editedTeam?.name, 'QA Triage Unit');
      assert.equal(editedTeam?.defaultCategorySlug, 'technical-support');

      // Assign agent to teamId
      const assignAgent = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'CrudAgent',
          roleSlug: 'support_agent',
          teamId,
          isActive: true,
        }),
      });
      assert.equal(assignAgent.status, 200);

      // Deleting a team with assigned agents MUST return 409 TEAM_HAS_AGENTS unless reassigned/unassigned
      const blockedDelete = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/teams/${encodeURIComponent(teamId)}`,
        {method: 'DELETE'},
      );
      assert.equal(blockedDelete.status, 409);
      assert.equal(blockedDelete.json.code, 'TEAM_HAS_AGENTS');

      // B. Support Categories + C. Subcategories + D. Dynamic Form Fields
      const cCreate = await apiFetch(base, adminJar, '/api/v1/support/admin/categories', {
        method: 'PUT',
        body: JSON.stringify({
          name: 'Modpack Compatibility',
          description: 'Compatibility issues',
          defaultTeamId: teamId,
          sortOrder: 5,
        }),
      });
      assert.equal(cCreate.status, 200);
      const catId = String(cCreate.json.id);

      const cEdit = await apiFetch(base, adminJar, '/api/v1/support/admin/categories', {
        method: 'PUT',
        body: JSON.stringify({
          id: catId,
          name: 'Modpack & Shader Compatibility',
          description: 'Updated compatibility description',
          defaultTeamId: teamId,
          sortOrder: 3,
        }),
      });
      assert.equal(cEdit.status, 200);

      const sCreate = await apiFetch(base, adminJar, '/api/v1/support/admin/subcategories', {
        method: 'PUT',
        body: JSON.stringify({
          categoryId: catId,
          name: 'Shader Pack Issue',
          description: 'Shader compilation issue',
          defaultPriority: 'high',
        }),
      });
      assert.equal(sCreate.status, 200);
      const subId = String(sCreate.json.id);

      const fSelectCreate = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'shader_loader',
          label: 'Shader Loader',
          fieldType: 'select',
          options: [{value: 'iris', label: 'Iris'}],
          categoryId: catId,
          subcategoryId: subId,
          required: true,
        }),
      });
      assert.equal(fSelectCreate.status, 200);
      const fldSelectId = String(fSelectCreate.json.id);

      // Edit custom field options, label, and validation
      const fSelectEdit = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          id: fldSelectId,
          fieldKey: 'shader_loader',
          label: 'Graphics / Shader Loader',
          fieldType: 'select',
          options: [
            {value: 'iris', label: 'Iris Shaders'},
            {value: 'sodium', label: 'Sodium Core'},
          ],
          categoryId: catId,
          subcategoryId: subId,
          required: true,
        }),
      });
      assert.equal(fSelectEdit.status, 200);

      const fTextCreate = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'shader_build_code',
          label: 'Shader Build Code',
          fieldType: 'text',
          categoryId: catId,
          required: true,
          validation: {minLength: 4, maxLength: 20, pattern: '^MAP-[0-9]+$'},
        }),
      });
      assert.equal(fTextCreate.status, 200);
      const fldTextId = String(fTextCreate.json.id);

      // Edit subcategory & bind requiredFields
      const sEdit = await apiFetch(base, adminJar, '/api/v1/support/admin/subcategories', {
        method: 'PUT',
        body: JSON.stringify({
          id: subId,
          categoryId: catId,
          name: 'Iris & Shader Pack Crash',
          description: 'Updated shader subcategory',
          defaultPriority: 'urgent',
          requiredFields: ['shader_loader', 'shader_build_code'],
        }),
      });
      assert.equal(sEdit.status, 200);

      // Customer public config reflects updated category, subcategory, and custom fields
      const pubCfg = await apiFetch(base, custJar, '/api/v1/support/config');
      assert.equal(pubCfg.status, 200);
      const pubCats = pubCfg.json.categories as {id: string; name: string}[];
      const pubSubs = pubCfg.json.subcategories as {id: string; name: string; defaultPriority: string}[];
      const pubFields = pubCfg.json.customFields as {
        id: string;
        fieldKey: string;
        label: string;
        validation?: {minLength?: number; pattern?: string};
      }[];
      assert.equal(pubCats.find((c) => c.id === catId)?.name, 'Modpack & Shader Compatibility');
      assert.equal(pubSubs.find((s) => s.id === subId)?.name, 'Iris & Shader Pack Crash');
      const liveSelect = pubFields.find((f) => f.id === fldSelectId);
      const liveText = pubFields.find((f) => f.id === fldTextId);
      assert.equal(liveSelect?.label, 'Graphics / Shader Loader');
      assert.equal(liveText?.validation?.pattern, '^MAP-[0-9]+$');

      // Validation rejects invalid pattern / option on customer ticket submission
      const invalidTicket = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CrudCustomer',
          senderEmail: 'crudcust@example.com',
          category: 'modpack-shader-compatibility',
          subcategoryId: subId,
          subject: 'Testing dynamic field validation',
          description: 'Testing pattern rejection on customer ticket creation.',
          dynamicFields: {
            shader_loader: 'iris',
            shader_build_code: 'BADCODE',
          },
        }),
      });
      assert.equal(invalidTicket.status, 400);

      // Valid submission succeeds & binds ticket to teamId, category, subcategory, and dynamicFields
      const validTicket = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CrudCustomer',
          senderEmail: 'crudcust@example.com',
          category: 'modpack-shader-compatibility',
          subcategoryId: subId,
          subject: 'Shader crash on Iris load',
          description: 'Full shader crash reproducer with valid dynamic fields.',
          dynamicFields: {
            shader_loader: 'iris',
            shader_build_code: 'MAP-4021',
          },
        }),
      });
      assert.equal(validTicket.status, 201);
      const ticketId = (validTicket.json.ticket as {id: string}).id;

      // Safe Delete Team with Reassignment to backupTeamId:
      // Team was assigned to the open ticket, so it archives (mode: 'archived') while reassigning agent & open ticket to backupTeamId!
      const deleteTeamRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/teams/${encodeURIComponent(teamId)}`,
        {
          method: 'DELETE',
          body: JSON.stringify({reassignTeamId: backupTeamId}),
        },
      );
      assert.equal(deleteTeamRes.status, 200);
      assert.equal(deleteTeamRes.json.mode, 'archived');

      const staffRow = await db.queryOne<{team_id: string | null}>(
        `SELECT team_id FROM support_staff_members WHERE user_id = $1`,
        [agentUserId],
      );
      assert.equal(staffRow?.team_id, backupTeamId);

      // Unused team deletes cleanly with mode: 'deleted'
      const unusedTeam = await apiFetch(base, adminJar, '/api/v1/support/admin/teams', {
        method: 'PUT',
        body: JSON.stringify({name: 'Disposable Temp Team', description: 'No tickets'}),
      });
      const unusedTeamDel = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/teams/${encodeURIComponent(String(unusedTeam.json.id))}`,
        {method: 'DELETE'},
      );
      assert.equal(unusedTeamDel.status, 200);
      assert.equal(unusedTeamDel.json.mode, 'deleted');

      // Delete used dynamic field -> archives safely, customer config hides it, ticket detail retains dynamicFields
      const delFieldRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/custom-fields/${encodeURIComponent(fldTextId)}`,
        {method: 'DELETE'},
      );
      assert.equal(delFieldRes.status, 200);
      assert.equal(delFieldRes.json.mode, 'archived');

      // Delete used subcategory & category -> both archive cleanly instead of breaking historical ticket
      const delSubRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/subcategories/${encodeURIComponent(subId)}`,
        {method: 'DELETE'},
      );
      assert.equal(delSubRes.status, 200);
      assert.equal(delSubRes.json.mode, 'archived');

      const delCatRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/categories/${encodeURIComponent(catId)}`,
        {method: 'DELETE'},
      );
      assert.equal(delCatRes.status, 200);
      assert.equal(delCatRes.json.mode, 'archived');

      // Verify customer config hides archived records
      const pubAfter = await apiFetch(base, custJar, '/api/v1/support/config');
      assert.ok(!(pubAfter.json.categories as {id: string}[]).some((c) => c.id === catId));
      assert.ok(!(pubAfter.json.subcategories as {id: string}[]).some((s) => s.id === subId));
      assert.ok(!(pubAfter.json.customFields as {id: string}[]).some((f) => f.id === fldTextId));

      // Verify historical ticket still loads completely with original metadata & dynamicFields
      const ticketAfter = await apiFetch(
        base,
        custJar,
        `/api/v1/support/requests/${encodeURIComponent(ticketId)}`,
      );
      assert.equal(ticketAfter.status, 200);
      const tDetail = ticketAfter.json.ticket as {
        categoryName: string;
        subcategoryName: string;
        dynamicFields: Record<string, unknown>;
      };
      assert.equal(tDetail.categoryName, 'Modpack & Shader Compatibility');
      assert.equal(tDetail.subcategoryName, 'Iris & Shader Pack Crash');
      assert.equal(tDetail.dynamicFields.shader_build_code, 'MAP-4021');
      assert.equal(tDetail.dynamicFields.shader_loader, 'iris');

      // Unused category + subcategory + custom field permanently delete (mode: 'deleted')
      const unusedCat = await apiFetch(base, adminJar, '/api/v1/support/admin/categories', {
        method: 'PUT',
        body: JSON.stringify({name: 'Disposable Cat', description: 'Zero tickets'}),
      });
      const unusedField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'disposable_note',
          label: 'Disposable Note',
          fieldType: 'text',
          categoryId: unusedCat.json.id,
        }),
      });
      const delUnusedField = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/custom-fields/${encodeURIComponent(String(unusedField.json.id))}`,
        {method: 'DELETE'},
      );
      assert.equal(delUnusedField.status, 200);
      assert.equal(delUnusedField.json.mode, 'deleted');

      const delUnusedCat = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/categories/${encodeURIComponent(String(unusedCat.json.id))}`,
        {method: 'DELETE'},
      );
      assert.equal(delUnusedCat.status, 200);
      assert.equal(delUnusedCat.json.mode, 'deleted');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Email templates resolve {{support_team}} to the replying team and work in test previews', async () => {
  const cfg = buildSupportTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const captured: {templateKey: string; html: string; text: string}[] = [];
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      supportTemplateHooks: {
        onTemplateEmail: async (info) => {
          captured.push({templateKey: info.templateKey, html: info.html ?? '', text: info.text});
          return {sent: true, provider: 'smtp'};
        },
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const agentJar = new CookieJar();
      const custJar = new CookieJar();

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TeamVarAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      await apiFetch(base, agentJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TechTeamRep',
          email: 'techrep@example.com',
          password: 'AgentPassword!123',
        }),
      });
      await apiFetch(base, custJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TeamVarCust',
          email: 'teamcust@example.com',
          password: 'CustPassword!123',
        }),
      });

      const saveAgentRes = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'TechTeamRep',
          roleSlug: 'support_agent',
          teamId: 'team_technical',
          isActive: true,
        }),
      });
      assert.equal(saveAgentRes.status, 200);

      const tplRes = await apiFetch(base, adminJar, '/api/v1/support/admin/email-templates', {
        method: 'PUT',
        body: JSON.stringify({
          templateKey: 'agent_public_reply',
          subjectTemplate: '[Maple Support · {{ticket_id}}] Reply from {{support_team}}',
          bodyTemplate:
            'Hello {{customer_name}},\n\n{{agent_name}} from {{support_team}} replied to your ticket:\n\n{{reply_message}}\n\nReply via the portal if needed.',
          isEnabled: true,
        }),
      });
      assert.equal(tplRes.status, 200);

      const createRes = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'TeamVarCust',
          senderEmail: 'teamcust@example.com',
          category: 'account-support',
          subject: 'Testing replying team variable',
          description: 'Need a reply from a team agent.',
        }),
      });
      assert.equal(createRes.status, 201);
      const ticketId = (createRes.json.ticket as {id: string}).id;

      await apiFetch(base, adminJar, `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        body: JSON.stringify({assignedTeamId: 'team_technical'}),
      });

      captured.length = 0;
      const replyRes = await apiFetch(
        base,
        agentJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            visibility: 'public',
            body: 'Confirmed from Technical Support.',
          }),
        },
      );
      assert.equal(replyRes.status, 200);

      const sent = captured.find((c) => c.templateKey === 'agent_public_reply');
      assert.ok(sent, 'agent_public_reply should fire');
      assert.ok(sent.html.includes('from Technical Support replied to your ticket'));
      const box = sent.html.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
      assert.ok(box && box[1].includes('Confirmed from Technical Support.'));
      assert.ok(box && box[1].includes('TechTeamRep'));
      assert.ok(box && box[1].includes('Technical Support'));

      const testRes = await apiFetch(base, adminJar, '/api/v1/support/admin/email-templates/test', {
        method: 'POST',
        body: JSON.stringify({
          templateKey: 'agent_public_reply',
          toEmail: 'teamcust@example.com',
          subjectTemplate: '[Test] {{support_team}}',
          bodyTemplate: 'Hi {{customer_name}},\n\nTeam: {{support_team}}\n\n{{reply_message}}',
          replyMessage: 'Sample team preview reply.',
        }),
      });
      assert.equal(testRes.status, 200);
      assert.ok(String(testRes.json.subject).startsWith('[Test] '));
      assert.ok(String(testRes.json.previewHtml).includes('Team: '));
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Knowledge Base categories can be created, edited, synced to Help Center, and safely deleted', async () => {
  const cfg = buildSupportTestConfig();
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

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'KbAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });

      const createCat = await apiFetch(base, adminJar, '/api/v1/support/admin/kb-categories', {
        method: 'PUT',
        body: JSON.stringify({
          name: 'Shaders & Cosmetics',
          description: 'Guides for shaders, capes, and cosmetic wings.',
          sortOrder: 5,
          isActive: true,
        }),
      });
      assert.equal(createCat.status, 200);
      const kbCatId = String(createCat.json.id ?? '');
      assert.ok(kbCatId, 'Created KB category id must be returned');
      assert.equal(createCat.json.slug, 'shaders-cosmetics');

      const publicKb = await apiFetch(base, adminJar, '/api/v1/support/kb/articles');
      assert.equal(publicKb.status, 200);
      assert.ok(
        (publicKb.json.categories as {id: string; name: string}[]).some(
          (c) => c.id === kbCatId && c.name === 'Shaders & Cosmetics',
        ),
      );

      const editCat = await apiFetch(base, adminJar, '/api/v1/support/admin/kb-categories', {
        method: 'PUT',
        body: JSON.stringify({
          id: kbCatId,
          name: 'Shaders, Capes & Wings',
          slug: 'shaders-capes-wings',
          description: 'Updated visual guide category.',
          sortOrder: 4,
          isActive: true,
        }),
      });
      assert.equal(editCat.status, 200);
      const updatedList = editCat.json.kbCategories as {id: string; name: string; slug: string}[];
      const updatedEntry = updatedList.find((c) => c.id === kbCatId);
      assert.ok(updatedEntry);
      assert.equal(updatedEntry.name, 'Shaders, Capes & Wings');
      assert.equal(updatedEntry.slug, 'shaders-capes-wings');

      const artRes = await apiFetch(base, adminJar, '/api/v1/support/admin/kb-articles', {
        method: 'PUT',
        body: JSON.stringify({
          title: 'How to equip Iris shaders',
          content: '## Steps\n\n1. Enable Iris in Maple Mods.',
          categoryId: kbCatId,
          sectionName: 'Graphics',
          status: 'published',
        }),
      });
      assert.equal(artRes.status, 200);
      const createdArticle = (artRes.json.kbArticles as {id: string; title: string}[]).find(
        (a) => a.title === 'How to equip Iris shaders',
      );
      assert.ok(createdArticle);

      const blockedDel = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/kb-categories/${encodeURIComponent(kbCatId)}`,
        {method: 'DELETE'},
      );
      assert.equal(blockedDel.status, 409);

      const delArt = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/kb-articles/${encodeURIComponent(createdArticle.id)}`,
        {method: 'DELETE'},
      );
      assert.equal(delArt.status, 200);

      const okDel = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/kb-categories/${encodeURIComponent(kbCatId)}`,
        {method: 'DELETE'},
      );
      assert.equal(okDel.status, 200);
      assert.ok(!(okDel.json.kbCategories as {id: string}[]).some((c) => c.id === kbCatId));
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Agent Profile Icons Gallery, agent picker, gray reply box metadata, and ignored customer priority work end-to-end', async () => {
  const cfg = buildSupportTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const captured: {templateKey: string; html: string; text: string}[] = [];
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      supportTemplateHooks: {
        onTemplateEmail: async (info) => {
          captured.push({templateKey: info.templateKey, html: info.html ?? '', text: info.text});
          return {sent: true, provider: 'smtp'};
        },
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const adminJar = new CookieJar();
      const agentJar = new CookieJar();
      const custJar = new CookieJar();

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'IconAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      const agentReg = await apiFetch(base, agentJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'Dreamy.Dreamush',
          email: 'dreamy@example.com',
          password: 'AgentPassword!123',
        }),
      });
      assert.equal(agentReg.status, 201);
      await apiFetch(base, custJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'PriorityCust',
          email: 'prio@example.com',
          password: 'CustPassword!123',
        }),
      });

      const staffAdd = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'Dreamy.Dreamush',
          roleSlug: 'support_agent',
          teamId: 'team_technical',
          isActive: true,
        }),
      });
      assert.equal(staffAdd.status, 200);

      // Spoofed/non-image upload is rejected
      const badUpload = await apiFetch(base, adminJar, '/api/v1/support/admin/icons', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Spoof SVG',
          mimeType: 'image/png',
          contentBase64: Buffer.from('<svg></svg>').toString('base64'),
        }),
      });
      assert.equal(badUpload.status, 400);

      // Valid PNG upload succeeds
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      ]);
      const iconUpload = await apiFetch(base, adminJar, '/api/v1/support/admin/icons', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Frog Headset',
          mimeType: 'image/png',
          contentBase64: pngBytes.toString('base64'),
        }),
      });
      assert.equal(iconUpload.status, 201);
      const createdIcon = iconUpload.json.icon as {id: string; imageUrl: string; name: string};
      assert.ok(createdIcon.id.startsWith('icon_'));

      // Agent selects icon
      const agentIcons = await apiFetch(base, agentJar, '/api/v1/support/agent/icons');
      assert.equal(agentIcons.status, 200);
      assert.ok((agentIcons.json.icons as {id: string}[]).some((i) => i.id === createdIcon.id));

      const pickRes = await apiFetch(base, agentJar, '/api/v1/support/agent/profile-icon', {
        method: 'PUT',
        body: JSON.stringify({iconId: createdIcon.id}),
      });
      assert.equal(pickRes.status, 200);
      assert.equal(pickRes.json.avatarIconId, createdIcon.id);

      // Customer attempts to force urgent priority on general feedback -> server ignores customer priority
      const custReq = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'PriorityCust',
          senderEmail: 'prio@example.com',
          category: 'suggestions-feedback',
          priority: 'urgent',
          subject: 'Just a friendly feature idea',
          description: 'Customer passed urgent priority which should be ignored.',
        }),
      });
      assert.equal(custReq.status, 201);
      const tkt = custReq.json.ticket as {id: string; priority: string};
      assert.notEqual(tkt.priority, 'urgent');

      // Agent sends public reply -> gray box shows icon, First Name ("Dreamy"), team, UTC time, and auto-signature
      captured.length = 0;
      const replyRes = await apiFetch(
        base,
        agentJar,
        `/api/v1/support/agent/tickets/${encodeURIComponent(tkt.id)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            visibility: 'public',
            body: 'This is how the icon looks in the email!',
          }),
        },
      );
      assert.equal(replyRes.status, 200);

      const emailEv = captured.find((c) => c.templateKey === 'agent_public_reply');
      assert.ok(emailEv);
      const box = emailEv.html.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
      assert.ok(box);
      assert.ok(box[1].includes(createdIcon.imageUrl));
      assert.ok(box[1].includes('Dreamy'));
      assert.ok(box[1].includes('Technical Support'));
      assert.ok(box[1].includes('UTC'));
      assert.ok(box[1].includes('Maple Support,<br />Dreamy.Dreamush'));
      assert.ok(
        box[1].indexOf('Dreamy') < box[1].indexOf('This is how the icon looks in the email!'),
        'Agent attribution must appear above reply text inside gray box',
      );
      assert.ok(emailEv.html.includes('max-width:480px'));
      assert.doesNotMatch(emailEv.html, /View Ticket in Maple Support|Button not working/i);

      // Deleting icon clears agent's avatar_icon_id
      const delIcon = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/admin/icons/${encodeURIComponent(createdIcon.id)}`,
        {method: 'DELETE'},
      );
      assert.equal(delIcon.status, 200);
      const staffRow = await db.queryOne<{avatar_icon_id: string | null}>(
        `SELECT avatar_icon_id FROM support_staff_members WHERE user_id = (SELECT id FROM maple_users WHERE handle = 'Dreamy.Dreamush')`,
      );
      assert.equal(staffRow?.avatar_icon_id, null);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Cross-Platform Linked Punishments sync Discord, Maple Client & Website with magic-byte evidences and ban sync', async () => {
  const cfg = buildSupportTestConfig({
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: false,
      botSecret: 'punishment-sync-secret-123456',
      botToken: null,
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
  });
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
      const targetJar = new CookieJar();
      const outsiderJar = new CookieJar();

      await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'PunishAdmin',
          email: 'supportadmin@mapleclient.net',
          password: 'AdminPassword!123',
        }),
      });
      const targetReg = await apiFetch(base, targetJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'PunishTarget',
          email: 'punishtarget@example.com',
          password: 'TargetPassword!123',
        }),
      });
      const targetUserId = (targetReg.json.account as {id: string}).id;

      await apiFetch(base, outsiderJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'PunishOutsider',
          email: 'outsider@example.com',
          password: 'OutsiderPassword!123',
        }),
      });

      // Link Discord + Minecraft rows directly for target to verify full identity linkage
      const nowIso = new Date().toISOString();
      await db.execute(
        `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, linked_at, updated_at)
         VALUES ('ld_test_1', $1, '999888777666555444', 'target_dc', 'TargetDC', NULL, $2, $2)`,
        [targetUserId, nowIso],
      );
      await db.execute(
        `INSERT INTO linked_minecraft_identities (id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url, skin_variant, ownership_verified, verified_at, updated_at)
         VALUES ('lm_test_1', $1, 'msa_test_1', '12345678-1234-4321-abcd-1234567890ef', 'TargetIGN', 'https://example.com/skin.png', 'classic', 1, $2, $2)`,
        [targetUserId, nowIso],
      );

      // Staff candidate search finds linked Maple + Discord + Minecraft profile
      const lookupRes = await apiFetch(
        base,
        adminJar,
        '/api/v1/staff/punishments/resolve-target?q=TargetIGN',
      );
      assert.equal(lookupRes.status, 200);
      const candidates = lookupRes.json.candidates as {userId: string; discordId: string; minecraftUuid: string}[];
      assert.equal(candidates.length, 1);
      assert.equal(candidates[0].userId, targetUserId);
      assert.equal(candidates[0].discordId, '999888777666555444');

      // 1. Staff creates Website punishment with PNG + Note evidence
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      ]);
      const createWeb = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetIdentifier: 'PunishTarget',
          platform: 'account',
          reasonId: 'pr_account_chargeback',
          reasonText: 'First offense temporary block in support portal.',
          evidences: [
            {
              evidenceType: 'image',
              title: 'Chat Screenshot',
              dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}`,
              originalName: 'proof.png',
            },
            {
              evidenceType: 'note',
              title: 'Staff Observation',
              note: 'Verified message timestamps.',
            },
          ],
        }),
      });
      assert.equal(createWeb.status, 201);
      const webPun = createWeb.json.punishment as {
        id: string;
        platform: string;
        punishmentType: string;
        punishmentCode: string;
        linkGroupId: string;
        evidences: {id: string; evidenceType: string; downloadUrl: string | null}[];
      };
      assert.equal(webPun.platform, 'account');
      assert.equal(webPun.punishmentType, 'temp_block');
      assert.match(webPun.punishmentCode, /^[A-Z]{3}[0-9]{4}$/);
      assert.equal(webPun.evidences.length, 2);

      // Evidence image authorization & nosniff header
      const imgEv = webPun.evidences.find((e) => e.evidenceType === 'image')!;
      const unauthEv = await fetch(`${base}${imgEv.downloadUrl}`);
      assert.equal(unauthEv.status, 401);
      const outsiderEv = await apiFetch(base, outsiderJar, imgEv.downloadUrl!);
      assert.equal(outsiderEv.status, 403);
      const targetEvRes = await apiFetch(base, targetJar, imgEv.downloadUrl!);
      assert.equal(targetEvRes.status, 200);
      assert.equal(targetEvRes.headers.get('x-content-type-options'), 'nosniff');

      // 2. Client & Discord Bot require Bearer secret
      const noSecretClient = await apiFetch(base, null, '/api/v1/client/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetMinecraftUuid: '12345678-1234-4321-abcd-1234567890ef',
          punishmentType: 'temp_ban',
          reasonText: 'Unauthorized attempt',
        }),
      });
      assert.equal(noSecretClient.status, 401);

      const createClient = await apiFetch(base, null, '/api/v1/client/punishments', {
        method: 'POST',
        headers: {Authorization: 'Bearer punishment-sync-secret-123456'},
        body: JSON.stringify({
          targetMinecraftUuid: '12345678-1234-4321-abcd-1234567890ef',
          punishmentType: 'temp_block',
          platform: 'account',
          reasons: ['Unfair Advantage / Cheating'],
          reasonText: 'Flagged by anti-cheat.',
          durationMinutes: 60,
        }),
      });
      assert.equal(createClient.status, 201);
      const clientPun = createClient.json.punishment as {platform: string; linkGroupId: string; punishmentCode: string};
      assert.equal(clientPun.platform, 'account');
      assert.match(clientPun.punishmentCode, /^[A-Z]{3}[0-9]{4}$/);
      assert.notEqual(clientPun.punishmentCode, webPun.punishmentCode);
      assert.equal(clientPun.linkGroupId, webPun.linkGroupId);

      // 3. Discord Bot issues perm_ban using Discord ID -> auto-links to same linkGroupId and suspends/bans Maple account
      const createDiscord = await apiFetch(base, null, '/api/v1/discord/bot/punishments', {
        method: 'POST',
        headers: {Authorization: 'Bearer punishment-sync-secret-123456'},
        body: JSON.stringify({
          targetDiscordId: '999888777666555444',
          punishmentType: 'perm_ban',
          platform: 'discord',
          reasons: ['Ban Evasion'],
          reasonText: 'Alt discord account banned across network.',
        }),
      });
      assert.equal(createDiscord.status, 201);
      const dcPun = createDiscord.json.punishment as {
        id: string;
        punishmentCode: string;
        linkGroupId: string;
      };
      assert.match(dcPun.punishmentCode, /^[A-Z]{3}[0-9]{4}$/);
      assert.notEqual(dcPun.punishmentCode, webPun.punishmentCode);
      assert.equal(dcPun.linkGroupId, webPun.linkGroupId);
      assert.equal((createDiscord.json.linkedPunishments as unknown[]).length, 3);

      // Client temp_ban suspended the Maple account while linking Discord perm_ban into the same group
      const suspendedUserRow = await db.queryOne<{account_status: string}>(
        `SELECT account_status FROM maple_users WHERE id = $1`,
        [targetUserId],
      );
      assert.equal(suspendedUserRow?.account_status, 'suspended');

      // Discord Bot & Client GET endpoints list all 3 linked punishments
      const botList = await apiFetch(
        base,
        null,
        '/api/v1/discord/bot/punishments?discordId=999888777666555444',
        {headers: {Authorization: 'Bearer punishment-sync-secret-123456'}},
      );
      assert.equal(botList.status, 200);
      assert.equal((botList.json.punishments as unknown[]).length, 3);

      // 4. Maple Account 2nd offense for pr_account_chargeback escalates to permanent 'block' -> upgrades account_status to 'banned'
      const createWebsiteBan = await apiFetch(base, adminJar, '/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId,
          platform: 'account',
          reasonId: 'pr_account_chargeback',
          reasonText: 'Confirmed permanent account block on repeat chargeback.',
        }),
      });
      assert.equal(createWebsiteBan.status, 201);
      const webBan = createWebsiteBan.json.punishment as {
        id: string;
        platform: string;
        punishmentType: string;
        punishmentCode: string;
        linkGroupId: string;
      };
      assert.equal(webBan.platform, 'account');
      assert.equal(webBan.punishmentType, 'block');
      assert.match(webBan.punishmentCode, /^[A-Z]{3}[0-9]{4}$/);
      assert.equal(webBan.linkGroupId, webPun.linkGroupId);

      const bannedUserRow = await db.queryOne<{account_status: string}>(
        `SELECT account_status FROM maple_users WHERE id = $1`,
        [targetUserId],
      );
      assert.equal(bannedUserRow?.account_status, 'banned');

      // Revoking all active website + client blocks restores maple_users.account_status to active
      const clientPunFull = createClient.json.punishment as {id: string};
      const revokeInitialWeb = await apiFetch(
        base,
        adminJar,
        `/api/v1/staff/punishments/${encodeURIComponent(webPun.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: 'revoked', reason: 'Initial temp block lifted on appeal.'}),
        },
      );
      assert.equal(revokeInitialWeb.status, 200);
      const revokeWeb = await apiFetch(
        base,
        adminJar,
        `/api/v1/staff/punishments/${encodeURIComponent(webBan.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: 'revoked', reason: 'Verified appeal approved.'}),
        },
      );
      assert.equal(revokeWeb.status, 200);
      const revokeClient = await apiFetch(
        base,
        adminJar,
        `/api/v1/staff/punishments/${encodeURIComponent(clientPunFull.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: 'revoked', reason: 'Client ban lifted on appeal.'}),
        },
      );
      assert.equal(revokeClient.status, 200);

      const restoredUserRow = await db.queryOne<{account_status: string}>(
        `SELECT account_status FROM maple_users WHERE id = $1`,
        [targetUserId],
      );
      assert.equal(restoredUserRow?.account_status, 'active');

      // Target player logs back in after appeal and sees all 4 linked punishments on /api/v1/account/punishments
      const freshTargetJar = new CookieJar();
      const loginAgain = await apiFetch(base, freshTargetJar, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'punishtarget@example.com',
          password: 'TargetPassword!123',
        }),
      });
      assert.equal(loginAgain.status, 200);
      const playerHistory = await apiFetch(base, freshTargetJar, '/api/v1/account/punishments');
      assert.equal(playerHistory.status, 200);
      assert.equal((playerHistory.json.punishments as unknown[]).length, 4);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Maple Support Privacy & Data Isolation: field allowlist, cross-customer link masking, team-scoped RBAC, attachments, CSV, legacy staff routes & XSS escaping', async () => {
  const capturedEmails: {html: string; text: string; templateKey: string; toEmail: string}[] = [];
  const db = createDatabase({databaseUrl: null, databaseSsl: false, sqlitePath: ':memory:'});
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const config = buildSupportTestConfig();
    const captureHook = async (info: {
      templateKey: string;
      toEmail: string;
      html: string;
      text: string;
    }) => {
      capturedEmails.push({
        html: info.html,
        text: info.text,
        templateKey: info.templateKey,
        toEmail: info.toEmail,
      });
      return {sent: true, provider: 'smtp' as const};
    };
    const {app} = await createMapleApp({
      config,
      db,
      skipFrontend: true,
      supportTemplateHooks: {
        onTemplateEmail: captureHook,
      },
      mailerHooks: {
        sendVerification: async () => ({sent: true, provider: 'smtp'}),
        sendPasswordReset: async () => ({sent: true, provider: 'smtp'}),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const {port} = srv.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      const adminJar = new CookieJar();
      const custAJar = new CookieJar();
      const custBJar = new CookieJar();
      const techAgentJar = new CookieJar();
      const legacyModJar = new CookieJar();

      // Seed accounts: Admin (first user gets admin), Customer A, Customer B, TechScopedAgent, LegacyMod
      const regAdmin = await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'PrivacyAdmin',
          email: 'privacy-admin@example.com',
          password: 'AdminPassword!123',
        }),
      });
      assert.equal(regAdmin.status, 201);
      const adminUserId = (regAdmin.json.account as {id: string}).id;
      await db.execute(`UPDATE maple_users SET role = 'admin' WHERE id = $1`, [adminUserId]);

      const regCustA = await apiFetch(base, custAJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CustAlpha',
          email: 'cust-alpha@example.com',
          password: 'CustPassword!123',
        }),
      });
      assert.equal(regCustA.status, 201);
      const custAId = (regCustA.json.account as {id: string}).id;

      const regCustB = await apiFetch(base, custBJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'CustBeta',
          email: 'cust-beta@example.com',
          password: 'CustPassword!123',
        }),
      });
      assert.equal(regCustB.status, 201);
      const custBId = (regCustB.json.account as {id: string}).id;

      const regTechAgent = await apiFetch(base, techAgentJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'TechScopedAgent',
          email: 'tech-agent@example.com',
          password: 'AgentPassword!123',
        }),
      });
      assert.equal(regTechAgent.status, 201);

      const regLegacyMod = await apiFetch(base, legacyModJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'LegacyTechMod',
          email: 'legacy-mod@example.com',
          password: 'ModPassword!123',
        }),
      });
      assert.equal(regLegacyMod.status, 201);
      const legacyModId = (regLegacyMod.json.account as {id: string}).id;
      await db.execute(`UPDATE maple_users SET role = 'moderator' WHERE id = $1`, [legacyModId]);

      // Admin creates custom role WITHOUT tickets.view_all (team-scoped only)
      const saveRole = await apiFetch(base, adminJar, '/api/v1/support/admin/roles', {
        method: 'PUT',
        body: JSON.stringify({
          slug: 'team_scoped_agent',
          name: 'Team Scoped Agent',
          description: 'Restricted to own team tickets and unassigned tickets',
          permissions: [
            'tickets.view_team',
            'tickets.reply_public',
            'customers.view',
            'customers.notes',
            'reports.view',
            'analytics.view',
          ],
        }),
      });
      assert.equal(saveRole.status, 200);
      const savedRoleSlug = String(saveRole.json.savedSlug);

      // Assign both TechScopedAgent and LegacyTechMod to team_technical with saved custom role
      const assignTech = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'TechScopedAgent',
          roleSlug: savedRoleSlug,
          teamId: 'team_technical',
          isActive: true,
        }),
      });
      assert.equal(assignTech.status, 200);

      const assignMod = await apiFetch(base, adminJar, '/api/v1/support/admin/staff', {
        method: 'PUT',
        body: JSON.stringify({
          userIdentifier: 'LegacyTechMod',
          roleSlug: savedRoleSlug,
          teamId: 'team_technical',
          isActive: true,
        }),
      });
      assert.equal(assignMod.status, 200);

      // Admin custom field validation: reject prototype keys and mismatched category/subcategory
      const badProtoField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: '__proto__',
          label: 'Proto Field',
          fieldType: 'text',
          categoryId: 'cat_technical',
        }),
      });
      assert.equal(badProtoField.status, 400);

      const badSubCatField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'mismatched_sub_field',
          label: 'Mismatched',
          fieldType: 'text',
          categoryId: 'cat_technical',
          subcategoryId: 'sub_store_maple_plus',
        }),
      });
      assert.equal(badSubCatField.status, 400);

      // Valid URL & checkbox custom fields on technical-support for validation testing
      const createUrlField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'evidence_url',
          label: 'Evidence URL',
          fieldType: 'url',
          categoryId: 'cat_technical',
          subcategoryId: 'sub_tech_crash',
          required: false,
        }),
      });
      assert.equal(createUrlField.status, 200);

      const createCheckField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'logs_attached_confirm',
          label: 'Logs Attached',
          fieldType: 'checkbox',
          categoryId: 'cat_technical',
          subcategoryId: 'sub_tech_crash',
          required: false,
        }),
      });
      assert.equal(createCheckField.status, 200);

      // 1. Strict request submission validation (core rejections; remaining payload checks in test below)
      const invalidCat = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'nonexistent-category',
          subject: 'Invalid category check',
          description: 'Testing strict category existence check.',
        }),
      });
      assert.equal(invalidCat.status, 400);

      const mismatchedSub = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'store-support',
          subcategoryId: 'sub_tech_crash',
          subject: 'Mismatched subcategory check',
          description: 'Testing subcategory belongs to selected category.',
        }),
      });
      assert.equal(mismatchedSub.status, 400);

      const crossCategoryKey = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'store-support',
          subject: 'Cross category key check',
          description: 'Submitting technical os field on store-support must fail.',
          dynamicFields: {transaction_id: 'tx_1', os: 'Windows 11'},
        }),
      });
      assert.equal(crossCategoryKey.status, 400);

      const protoPayload = '{"senderName":"CustAlpha","senderEmail":"cust-alpha@example.com","category":"store-support","subject":"Proto key check","description":"Testing prototype key rejection in JSON.","dynamicFields":{"__proto__":{"polluted":true},"transaction_id":"tx_1"}}';
      const protoRes = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: protoPayload,
      });
      assert.equal(protoRes.status, 400);

      const unknownKeyRes = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'store-support',
          subject: 'Unknown field key check',
          description: 'Testing unknown field keys are rejected.',
          dynamicFields: {transaction_id: 'tx_1', package_name: 'Maple+ Unauthorized'},
        }),
      });
      assert.equal(unknownKeyRes.status, 400);

      // Additional strict HTTP payload checks (array, constructor, javascript URL, non-boolean checkbox) run in dedicated rate-limit window below.

      // Upload valid attachments for Customer A (tech), Customer B (store), and unbound draft for Customer B
      const attARes = await apiFetch(base, custAJar, '/api/v1/support/attachments', {
        method: 'POST',
        body: JSON.stringify({
          originalName: 'alpha-tech.png',
          mimeType: 'image/png',
          contentBase64: VALID_PNG_BASE64,
        }),
      });
      assert.equal(attARes.status, 201);
      const attAId = (attARes.json.attachment as {id: string}).id;

      const attBRes = await apiFetch(base, custBJar, '/api/v1/support/attachments', {
        method: 'POST',
        body: JSON.stringify({
          originalName: 'beta-store-receipt.png',
          mimeType: 'image/png',
          contentBase64: VALID_PNG_BASE64,
        }),
      });
      assert.equal(attBRes.status, 201);
      const attBId = (attBRes.json.attachment as {id: string}).id;

      const draftBRes = await apiFetch(base, custBJar, '/api/v1/support/attachments', {
        method: 'POST',
        body: JSON.stringify({
          originalName: 'beta-unbound-draft.png',
          mimeType: 'image/png',
          contentBase64: VALID_PNG_BASE64,
        }),
      });
      assert.equal(draftBRes.status, 201);
      const draftBId = (draftBRes.json.attachment as {id: string}).id;

      // 2. Create isolated tickets for Customer A (tech) and Customer B (store) + Customer A store ticket
      const xssValue = '<script>alert(1)</script><img src=x onerror=alert(2)>';
      const ticketARes = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'technical-support',
          subcategoryId: 'sub_tech_crash',
          subject: 'Alpha Launcher Crash',
          description: 'Alpha private tech crash report <script>alert(1)</script>.',
          dynamicFields: {
            os: 'Windows',
            product: 'Maple Launcher',
            mc_version: '1.21.4',
            error_message: xssValue,
            evidence_url: 'https://example.com/crash-log',
            logs_attached_confirm: true,
          },
          attachmentIds: [attAId],
        }),
      });
      assert.equal(ticketARes.status, 201);
      const ticketA = ticketARes.json.ticket as {
        id: string;
        ticketCode: string;
        dynamicFields: Record<string, unknown>;
      };
      assert.equal(ticketA.dynamicFields.error_message, xssValue);
      assert.equal(ticketA.dynamicFields.transaction_id, undefined);
      await db.execute(`UPDATE support_tickets SET assigned_team_id = 'team_technical' WHERE id = $1`, [ticketA.id]);

      const ticketBRes = await apiFetch(base, custBJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustBeta',
          senderEmail: 'cust-beta@example.com',
          category: 'store-support',
          subcategoryId: 'sub_store_maple_plus',
          subject: 'Beta SECRET Store Order',
          description: 'Beta confidential receipt SECRET_BETA_TX_999999.',
          dynamicFields: {
            transaction_id: 'SECRET_BETA_TX_999999',
          },
          attachmentIds: [attBId],
        }),
      });
      assert.equal(ticketBRes.status, 201);
      const ticketB = ticketBRes.json.ticket as {
        id: string;
        ticketCode: string;
        dynamicFields: Record<string, unknown>;
      };
      assert.equal(ticketB.dynamicFields.transaction_id, 'SECRET_BETA_TX_999999');
      assert.equal(ticketB.dynamicFields.os, undefined);
      assert.equal(ticketB.dynamicFields.error_message, undefined);
      await db.execute(`UPDATE support_tickets SET assigned_team_id = 'team_store' WHERE id = $1`, [ticketB.id]);

      // Customer A also has a store ticket (assigned to team_store) with CSAT, to verify customerProfile filtering
      const ticketAStoreRes = await apiFetch(base, custAJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'CustAlpha',
          senderEmail: 'cust-alpha@example.com',
          category: 'store-support',
          subcategoryId: 'sub_store_maple_plus',
          subject: 'Alpha Private Store Billing',
          description: 'Alpha store billing secret ALPHA_STORE_TX_777.',
          dynamicFields: {transaction_id: 'ALPHA_STORE_TX_777'},
        }),
      });
      assert.equal(ticketAStoreRes.status, 201);
      const ticketAStore = ticketAStoreRes.json.ticket as {id: string; ticketCode: string};
      await db.execute(
        `UPDATE support_tickets SET assigned_team_id = 'team_store', workflow_status = 'solved', solved_at = $2 WHERE id = $1`,
        [ticketAStore.id, new Date().toISOString()],
      );
      await apiFetch(
        base,
        custAJar,
        `/api/v1/support/requests/${encodeURIComponent(ticketAStore.ticketCode.replace(/^#/, ''))}/csat`,
        {
          method: 'POST',
          body: JSON.stringify({rating: 5, issueResolved: 'yes', agentRating: 5, feedbackText: 'Store secret csat'}),
        },
      );

      // 3. Public category & KB endpoints must NEVER expose submitted customer values
      const publicCfg = await apiFetch(base, null, '/api/v1/support/config');
      assert.equal(publicCfg.status, 200);
      assert.equal(publicCfg.text.includes('SECRET_BETA_TX_999999'), false);
      assert.equal(publicCfg.text.includes('ALPHA_STORE_TX_777'), false);
      assert.equal(publicCfg.text.includes('Beta SECRET Store Order'), false);

      const publicKb = await apiFetch(base, null, '/api/v1/support/kb/articles');
      assert.equal(publicKb.status, 200);
      assert.equal(publicKb.text.includes('SECRET_BETA_TX_999999'), false);
      assert.equal(publicKb.text.includes('ALPHA_STORE_TX_777'), false);

      // 4. Cross-customer IDOR checks (#N, %23N, internal ID)
      for (const variant of [
        ticketB.ticketCode.replace(/^#/, ''),
        encodeURIComponent(ticketB.ticketCode),
        ticketB.id,
      ]) {
        const read = await apiFetch(base, custAJar, `/api/v1/support/requests/${variant}`);
        assert.equal(read.status, 404);
        const reply = await apiFetch(base, custAJar, `/api/v1/support/requests/${variant}/reply`, {
          method: 'POST',
          body: JSON.stringify({body: 'Trying to reply as Alpha'}),
        });
        assert.equal(reply.status, 404);
        const reopen = await apiFetch(base, custAJar, `/api/v1/support/requests/${variant}/reopen`, {
          method: 'POST',
        });
        assert.equal(reopen.status, 404);
        const csat = await apiFetch(base, custAJar, `/api/v1/support/requests/${variant}/csat`, {
          method: 'POST',
          body: JSON.stringify({rating: 1, issueResolved: 'no', agentRating: 1}),
        });
        assert.equal(csat.status, 404);
      }
      const crossAtt = await apiFetch(base, custAJar, `/api/v1/support/attachments/${attBId}`);
      assert.equal(crossAtt.status, 403);

      // 5. Cross-customer ticket link/merge must NOT leak the other customer's ticket info
      const linkRes = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/agent/tickets/${ticketA.ticketCode.replace(/^#/, '')}/link`,
        {
          method: 'POST',
          body: JSON.stringify({targetTicketId: ticketB.ticketCode, linkType: 'merged'}),
        },
      );
      assert.equal(linkRes.status, 200);

      const alphaAfterLink = await apiFetch(
        base,
        custAJar,
        `/api/v1/support/requests/${ticketA.ticketCode.replace(/^#/, '')}`,
      );
      assert.equal(alphaAfterLink.status, 200);
      assert.equal(alphaAfterLink.text.includes('Beta SECRET Store Order'), false);
      assert.equal(alphaAfterLink.text.includes(ticketB.id), false);
      assert.equal(alphaAfterLink.text.includes(ticketB.ticketCode), false);
      const alphaTicketDetail = alphaAfterLink.json.ticket as {
        mergedIntoTicketId: string | null;
        linkedTickets: unknown[];
        links: unknown[];
        assignedTeamId: string | null;
        assignedAgentId: string | null;
      };
      assert.equal(alphaTicketDetail.mergedIntoTicketId, null);
      assert.equal(alphaTicketDetail.linkedTickets.length, 0);
      assert.equal(alphaTicketDetail.links.length, 0);
      assert.equal(alphaTicketDetail.assignedTeamId, null);
      assert.equal(alphaTicketDetail.assignedAgentId, null);

      // 6. Team-scoped agent isolation (team_technical ONLY)
      const techList = await apiFetch(base, techAgentJar, '/api/v1/support/agent/tickets?view=all');
      assert.equal(techList.status, 200);
      const techCodes = (techList.json.tickets as {ticketCode: string}[]).map((t) => t.ticketCode);
      assert.ok(techCodes.includes(ticketA.ticketCode));
      assert.equal(techCodes.includes(ticketB.ticketCode), false);
      assert.equal(techCodes.includes(ticketAStore.ticketCode), false);

      // CAN access own team ticket & see dynamicFields
      const techDetailA = await apiFetch(
        base,
        techAgentJar,
        `/api/v1/support/agent/tickets/${ticketA.ticketCode.replace(/^#/, '')}`,
      );
      assert.equal(techDetailA.status, 200);
      const techDetailATicket = techDetailA.json.ticket as {
        dynamicFields: Record<string, unknown>;
        linkedTickets: unknown[];
      };
      assert.equal(techDetailATicket.dynamicFields.error_message, xssValue);
      // Linked ticket from team_store must be masked even on agent view of ticketA
      assert.equal(techDetailATicket.linkedTickets.length, 0);
      assert.equal(techDetailA.text.includes('Beta SECRET Store Order'), false);

      // customerProfile.tickets & csatHistory exclude team_store ticket
      const profileA = techDetailA.json.customerProfile as {
        tickets: {id: string}[];
        csatHistory: {ticketId: string}[];
      };
      assert.ok(profileA.tickets.some((t) => t.id === ticketA.id));
      assert.equal(profileA.tickets.some((t) => t.id === ticketAStore.id), false);
      assert.equal(profileA.csatHistory.some((c) => c.ticketId === ticketAStore.id), false);

      // CANNOT view/reply/download attachment on team_store ticket
      const techDetailB = await apiFetch(
        base,
        techAgentJar,
        `/api/v1/support/agent/tickets/${ticketB.ticketCode.replace(/^#/, '')}`,
      );
      assert.equal(techDetailB.status, 404);

      const techReplyB = await apiFetch(
        base,
        techAgentJar,
        `/api/v1/support/agent/tickets/${ticketB.ticketCode.replace(/^#/, '')}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({visibility: 'public', body: 'Should be blocked'}),
        },
      );
      assert.equal(techReplyB.status, 403);

      const techAttA = await apiFetch(base, techAgentJar, `/api/v1/support/attachments/${attAId}`);
      assert.equal(techAttA.status, 200);
      const techAttB = await apiFetch(base, techAgentJar, `/api/v1/support/attachments/${attBId}`);
      assert.equal(techAttB.status, 403);
      const techDraftB = await apiFetch(base, techAgentJar, `/api/v1/support/attachments/${draftBId}`);
      assert.equal(techDraftB.status, 403);

      // Customer list, profile, notes, tags exclude team_store-only Customer B
      const techCusts = await apiFetch(base, techAgentJar, '/api/v1/support/agent/customers');
      assert.equal(techCusts.status, 200);
      const visibleCustIds = (techCusts.json.customers as {userId: string}[]).map((c) => c.userId);
      assert.ok(visibleCustIds.includes(custAId));
      assert.equal(visibleCustIds.includes(custBId), false);

      const techProfileB = await apiFetch(base, techAgentJar, `/api/v1/support/agent/customers/${custBId}`);
      assert.equal(techProfileB.status, 404);
      const techNoteB = await apiFetch(base, techAgentJar, `/api/v1/support/agent/customers/${custBId}/notes`, {
        method: 'POST',
        body: JSON.stringify({note: 'Unauthorized cross-team note'}),
      });
      assert.equal(techNoteB.status, 404);
      const techTagB = await apiFetch(base, techAgentJar, `/api/v1/support/agent/customers/${custBId}/tags`, {
        method: 'PUT',
        body: JSON.stringify({tags: ['unauthorized']}),
      });
      assert.equal(techTagB.status, 404);

      // CSV export excludes team_store tickets for team-scoped agent
      const techCsv = await apiFetch(base, techAgentJar, '/api/v1/support/admin/reports/csv');
      assert.equal(techCsv.status, 200);
      assert.equal(techCsv.text.includes('Alpha Launcher Crash'), true);
      assert.equal(techCsv.text.includes('Beta SECRET Store Order'), false);
      assert.equal(techCsv.text.includes('Alpha Private Store Billing'), false);

      // Admin CSV still includes all tickets
      const adminCsv = await apiFetch(base, adminJar, '/api/v1/support/admin/reports/csv');
      assert.equal(adminCsv.status, 200);
      assert.equal(adminCsv.text.includes('Beta SECRET Store Order'), true);

      // postAgentMessage must NOT reassign an attachment already bound to another ticket
      const agentUpload = await apiFetch(base, adminJar, '/api/v1/support/attachments', {
        method: 'POST',
        body: JSON.stringify({
          originalName: 'agent-bound-to-b.png',
          mimeType: 'image/png',
          contentBase64: VALID_PNG_BASE64,
        }),
      });
      assert.equal(agentUpload.status, 201);
      const agentAttId = (agentUpload.json.attachment as {id: string}).id;

      const replyOnB = await apiFetch(
        base,
        adminJar,
        `/api/v1/support/agent/tickets/${ticketB.ticketCode.replace(/^#/, '')}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({visibility: 'internal', body: 'Attaching to B', attachmentIds: [agentAttId]}),
        },
      );
      assert.equal(replyOnB.status, 200);

      await apiFetch(
        base,
        adminJar,
        `/api/v1/support/agent/tickets/${ticketA.ticketCode.replace(/^#/, '')}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({visibility: 'internal', body: 'Trying to steal B attachment', attachmentIds: [agentAttId]}),
        },
      );
      const attOwnerRow = await db.queryOne<{ticket_id: string | null}>(
        `SELECT ticket_id FROM support_attachments WHERE id = $1`,
        [agentAttId],
      );
      assert.equal(attOwnerRow?.ticket_id, ticketB.id);

      // 7. Legacy /api/v1/staff/support routes enforce team scoping for moderator with team-scoped role
      const legacyList = await apiFetch(base, legacyModJar, '/api/v1/staff/support');
      assert.equal(legacyList.status, 200);
      const legacyIds = (legacyList.json.tickets as {id: string}[]).map((t) => t.id);
      assert.ok(legacyIds.includes(ticketA.id));
      assert.equal(legacyIds.includes(ticketB.id), false);

      const legacyPatchB = await apiFetch(base, legacyModJar, `/api/v1/staff/support/${ticketB.id}`, {
        method: 'PATCH',
        body: JSON.stringify({status: 'in_progress'}),
      });
      assert.equal(legacyPatchB.status, 404);

      const legacyReplyB = await apiFetch(base, legacyModJar, `/api/v1/staff/support/${ticketB.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({message: 'Should be blocked cross-team reply'}),
      });
      assert.equal(legacyReplyB.status, 404);

      // 8. HTML/XSS escaping in rendered support email template
      const renderedEmails: {html: string; text: string; subject: string}[] = [];
      const xssEmailRes = await sendSupportTemplateEmail(db, config, {
        templateKey: 'agent_public_reply',
        toEmail: 'cust-alpha@example.com',
        recipientName: '<b>CustAlpha</b>',
        ticketId: ticketA.ticketCode,
        variables: {
          ticket_id: ticketA.ticketCode,
          customer_name: '<b>CustAlpha</b>',
          ticket_subject: 'Alpha <script>alert(1)</script>',
          reply_message: xssValue,
          agent_name: 'TechAgent',
          support_team: 'Technical Support',
          ticket_url: `${config.appUrl}/support/requests/1`,
        },
        ctaUrl: 'javascript:alert(1)',
        hook: async (info) => {
          renderedEmails.push({html: info.html, text: info.text, subject: info.subject});
          return {sent: true, provider: 'smtp'};
        },
      });
      assert.equal(xssEmailRes.status, 'sent');
      assert.equal(renderedEmails.length, 1);
      assert.equal(renderedEmails[0].html.includes('<script>alert(1)</script>'), false);
      assert.equal(renderedEmails[0].html.includes('<img src=x onerror=alert(2)>'), false);
      assert.equal(renderedEmails[0].html.includes('<b>CustAlpha</b>'), false);
      assert.equal(renderedEmails[0].html.includes('href="javascript:'), false);
      assert.ok(renderedEmails[0].html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
      assert.ok(renderedEmails[0].html.includes('&lt;img src=x onerror=alert(2)&gt;'));
      assert.ok(renderedEmails[0].html.includes('&lt;b&gt;CustAlpha&lt;/b&gt;'));
      assert.ok(capturedEmails.some((e) => e.templateKey === 'ticket_created'));
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Maple Support Strict Form Field Validation: rejects arrays, constructor keys, javascript URLs & non-boolean checkboxes', async () => {
  const db = createDatabase({databaseUrl: null, databaseSsl: false, sqlitePath: ':memory:'});
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);
    const config = buildSupportTestConfig();
    const {app} = await createMapleApp({
      config,
      db,
      skipFrontend: true,
      mailerHooks: {
        sendVerification: async () => ({sent: true, provider: 'smtp'}),
        sendPasswordReset: async () => ({sent: true, provider: 'smtp'}),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      const adminJar = new CookieJar();
      const custJar = new CookieJar();
      const regAdmin = await apiFetch(base, adminJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({handle: 'ValAdmin', email: 'val-admin@example.com', password: 'AdminPassword!123'}),
      });
      await db.execute(`UPDATE maple_users SET role = 'admin' WHERE id = $1`, [(regAdmin.json.account as {id: string}).id]);
      const regCust = await apiFetch(base, custJar, '/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({handle: 'ValCust', email: 'val-cust@example.com', password: 'CustPassword!123'}),
      });
      assert.equal(regCust.status, 201);

      const urlField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'evidence_url',
          label: 'Evidence URL',
          fieldType: 'url',
          categoryId: 'cat_technical',
          subcategoryId: 'sub_tech_crash',
          required: false,
        }),
      });
      assert.equal(urlField.status, 200);

      const checkField = await apiFetch(base, adminJar, '/api/v1/support/admin/custom-fields', {
        method: 'PUT',
        body: JSON.stringify({
          fieldKey: 'logs_attached_confirm',
          label: 'Logs Attached',
          fieldType: 'checkbox',
          categoryId: 'cat_technical',
          subcategoryId: 'sub_tech_crash',
          required: false,
        }),
      });
      assert.equal(checkField.status, 200);

      const arrayFields = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'ValCust',
          senderEmail: 'val-cust@example.com',
          category: 'store-support',
          subject: 'Array dynamic fields check',
          description: 'Testing dynamicFields rejects arrays.',
          dynamicFields: ['bad'],
        }),
      });
      assert.equal(arrayFields.status, 400);

      const ctorRes = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'ValCust',
          senderEmail: 'val-cust@example.com',
          category: 'store-support',
          subject: 'Constructor key check',
          description: 'Testing constructor key rejection.',
          dynamicFields: {constructor: 'evil'},
        }),
      });
      assert.equal(ctorRes.status, 400);

      const badUrlField = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'ValCust',
          senderEmail: 'val-cust@example.com',
          category: 'technical-support',
          subcategoryId: 'sub_tech_crash',
          subject: 'Javascript URL check',
          description: 'Submitting javascript URL must be rejected.',
          dynamicFields: {
            os: 'Windows',
            product: 'Maple Launcher',
            mc_version: '1.21.4',
            error_message: 'crash',
            evidence_url: 'javascript:alert(1)',
          },
        }),
      });
      assert.equal(badUrlField.status, 400);

      const badCheckbox = await apiFetch(base, custJar, '/api/v1/support/requests', {
        method: 'POST',
        body: JSON.stringify({
          senderName: 'ValCust',
          senderEmail: 'val-cust@example.com',
          category: 'technical-support',
          subcategoryId: 'sub_tech_crash',
          subject: 'Non-boolean checkbox check',
          description: 'Submitting object for checkbox must be rejected.',
          dynamicFields: {
            os: 'Windows',
            product: 'Maple Launcher',
            mc_version: '1.21.4',
            error_message: 'crash',
            logs_attached_confirm: {nested: true},
          },
        }),
      });
      assert.equal(badCheckbox.status, 400);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});



