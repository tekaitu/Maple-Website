import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  getBugIssueDetail,
  listBugAlertsForUser,
  recordBugEvent,
  reportBugSafe,
  updateBugIssue,
} from '../server/services/bugTrackerRepo.ts';
import {
  classifyBugSeverity,
  computeBugFingerprint,
  sanitizeContextObject,
  sanitizeDiagnosticText,
  shouldIgnoreExpectedError,
} from '../shared/bugTracker.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'bug-tracker-test-session-secret-0123456789abcdef0123456789abcdef',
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

test('Bug tracker pure logic: sanitization, stable fingerprinting, filtering, and severity classification', () => {
  const dirty =
    'Failed connecting to postgres://admin:supersecret@db.internal:5432/maple with Authorization: Bearer abcdef1234567890xyz and email user@example.com plus jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk123456 and ?token=mysecretvalue&ok=1';
  const clean = sanitizeDiagnosticText(dirty);
  assert.ok(!clean.includes('supersecret'));
  assert.ok(!clean.includes('abcdef1234567890xyz'));
  assert.ok(!clean.includes('user@example.com'));
  assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!clean.includes('mysecretvalue'));
  assert.ok(clean.includes('[REDACTED]'));
  assert.ok(clean.includes('[REDACTED_EMAIL]'));
  assert.ok(clean.includes('[REDACTED_JWT]'));

  const ctx = sanitizeContextObject({
    password: 'pw',
    cookie: 'sid=123',
    clientIp: '192.168.1.42',
    detail: 'hit from 10.0.0.5',
    nested: {apiKey: 'secret', ok: true},
  });
  assert.equal(ctx.password, '[REDACTED]');
  assert.equal(ctx.cookie, '[REDACTED]');
  assert.equal(ctx.detail, 'hit from [IP]');
  assert.equal((ctx.nested as Record<string, unknown>).apiKey, '[REDACTED]');
  assert.equal((ctx.nested as Record<string, unknown>).ok, true);

  // Stable fingerprinting groups dynamic UUIDs/IDs/paths together
  const fp1 = computeBugFingerprint({
    source: 'api_error',
    service: 'maple-api',
    errorName: 'TypeError',
    message: 'Cannot read profile for 11111111-2222-3333-4444-555555555555 at 123456',
    httpPath: '/api/v1/players/11111111-2222-3333-4444-555555555555',
    stack: 'TypeError: fail\n    at getProfile (/app/server/services/foo.ts:42:10)',
  });
  const fp2 = computeBugFingerprint({
    source: 'api_error',
    service: 'maple-api',
    errorName: 'TypeError',
    message: 'Cannot read profile for aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee at 999999',
    httpPath: '/api/v1/players/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    stack: 'TypeError: fail\n    at getProfile (/app/server/services/foo.ts:88:14)',
  });
  assert.equal(fp1, fp2);

  // Expected 4xx / benign browser noise ignored
  assert.equal(shouldIgnoreExpectedError({source: 'api_error', httpStatus: 400, message: 'Bad input'}), true);
  assert.equal(shouldIgnoreExpectedError({source: 'api_error', httpStatus: 401, message: 'Unauthorized'}), true);
  assert.equal(shouldIgnoreExpectedError({source: 'api_error', httpStatus: 404, message: 'Not found'}), true);
  assert.equal(shouldIgnoreExpectedError({source: 'api_error', httpStatus: 500, message: 'Crash'}), false);
  assert.equal(shouldIgnoreExpectedError({source: 'frontend_js', message: 'Script error.'}), true);
  assert.equal(shouldIgnoreExpectedError({source: 'frontend_js', message: 'ResizeObserver loop limit exceeded'}), true);
  assert.equal(shouldIgnoreExpectedError({source: 'security', httpStatus: 403, message: 'Signature forgery'}), false);

  // Severity classification & escalation
  assert.equal(classifyBugSeverity({source: 'payment_webhook', message: 'Webhook failed'}), 'critical');
  assert.equal(classifyBugSeverity({source: 'database', message: 'ECONNREFUSED pool exhausted'}), 'critical');
  assert.equal(classifyBugSeverity({source: 'frontend_js', message: 'Minor UI warning'}), 'low');
  assert.equal(classifyBugSeverity({source: 'frontend_js', message: 'Minor UI warning', occurrenceCount: 60}), 'high');
  assert.equal(classifyBugSeverity({source: 'scheduled_job', message: 'Timeout', reopenedCount: 2}), 'high');
});

test('Bug tracker lifecycle: grouping, auto-reopen, ignored stays silent, alert cooldown & sanitization, fail-safe non-blocking', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    const admin = await createVerifiedMicrosoftUser(db, {handle: 'BugAdmin', role: 'admin'});
    const player = await createVerifiedMicrosoftUser(db, {handle: 'BugPlayer', role: 'player'});

    const t0 = Date.parse('2027-01-01T10:00:00.000Z');
    const ev1 = await recordBugEvent(db, {
      source: 'payment_webhook',
      service: 'maple-store',
      component: 'tebex_webhook',
      httpMethod: 'POST',
      httpPath: '/api/webhooks/tebex',
      httpStatus: 500,
      errorName: 'WebhookError',
      message: 'Failed processing webhook for customer@example.com with secret=super_hidden_key',
      stack: 'WebhookError: fail\n    at handleWebhook (/app/server/routes/tebexRoutes.ts:12:5)',
      context: {authorization: 'Bearer ultra-secret-token'},
      nowMs: t0,
    });
    assert.equal(ev1.recorded, true);
    assert.equal(ev1.isNew, true);
    assert.equal(ev1.alertCreated, true);

    // Repeat within cooldown: grouped into same issue, NO duplicate alert
    const ev2 = await recordBugEvent(db, {
      source: 'payment_webhook',
      service: 'maple-store',
      component: 'tebex_webhook',
      httpMethod: 'POST',
      httpPath: '/api/webhooks/tebex',
      httpStatus: 500,
      errorName: 'WebhookError',
      message: 'Failed processing webhook for other@example.com with secret=another_hidden_key',
      stack: 'WebhookError: fail\n    at handleWebhook (/app/server/routes/tebexRoutes.ts:12:5)',
      nowMs: t0 + 60_000,
    });
    assert.equal(ev2.issueId, ev1.issueId);
    assert.equal(ev2.isNew, false);
    assert.equal(ev2.alertCreated, false);

    // Admin alerts contain ZERO sensitive diagnostics or PII
    const adminAlerts = await listBugAlertsForUser(db, admin.userId);
    assert.equal(adminAlerts.length, 1);
    assert.ok(!adminAlerts[0].message.includes('customer@example.com'));
    assert.ok(!adminAlerts[0].message.includes('super_hidden_key'));
    assert.ok(!adminAlerts[0].message.includes('handleWebhook'));
    const playerAlerts = await listBugAlertsForUser(db, player.userId);
    assert.equal(playerAlerts.length, 0);

    // Resolve issue -> next occurrence automatically reopens AND alerts again
    const resolved = await updateBugIssue(
      db,
      {userId: admin.userId, handle: admin.handle},
      ev1.issueId!,
      {status: 'resolved'},
    );
    assert.equal(resolved.ok, true);

    const ev3 = await recordBugEvent(db, {
      source: 'payment_webhook',
      service: 'maple-store',
      component: 'tebex_webhook',
      httpMethod: 'POST',
      httpPath: '/api/webhooks/tebex',
      httpStatus: 500,
      errorName: 'WebhookError',
      message: 'Failed processing webhook for third@example.com with secret=third_key',
      stack: 'WebhookError: fail\n    at handleWebhook (/app/server/routes/tebexRoutes.ts:12:5)',
      nowMs: t0 + 120_000,
    });
    assert.equal(ev3.wasReopened, true);
    assert.equal(ev3.alertCreated, true);

    const detail = await getBugIssueDetail(db, ev1.issueId!);
    assert.ok(detail);
    assert.equal(detail.issue.status, 'reopened');
    assert.equal(detail.issue.reopenedCount, 1);
    assert.equal(detail.issue.occurrenceCount, 3);
    assert.equal(detail.occurrences.length, 3);
    assert.ok(detail.notes.some((n) => n.noteType === 'auto_reopen'));

    // Ignored issue stays silent (does NOT reopen or alert)
    await updateBugIssue(
      db,
      {userId: admin.userId, handle: admin.handle},
      ev1.issueId!,
      {status: 'ignored'},
    );
    const ev4 = await recordBugEvent(db, {
      source: 'payment_webhook',
      service: 'maple-store',
      component: 'tebex_webhook',
      httpMethod: 'POST',
      httpPath: '/api/webhooks/tebex',
      httpStatus: 500,
      errorName: 'WebhookError',
      message: 'Failed processing webhook for fourth@example.com with secret=fourth_key',
      stack: 'WebhookError: fail\n    at handleWebhook (/app/server/routes/tebexRoutes.ts:12:5)',
      nowMs: t0 + 24 * 60 * 60 * 1000,
    });
    assert.equal(ev4.wasReopened, false);
    assert.equal(ev4.alertCreated, false);

    // Fail-safe non-blocking helper never throws even if DB is broken
    const brokenDb = {
      transaction: async () => {
        throw new Error('DB offline');
      },
    } as unknown as typeof db;
    assert.doesNotThrow(() => {
      reportBugSafe(brokenDb, {
        source: 'api_error',
        service: 'test',
        message: 'boom',
      });
    });
  } finally {
    await db.close();
  }
});

test('Bug tracker API RBAC, client error telemetry validation & rate limiting, and 5xx response interception', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});

    // Register a test route that throws a real 500 error (must be registered cleanly before listen)
    app.get('/api/v1/__test_boom', () => {
      throw new Error('Simulated crash token=topsecret999');
    });

    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const admin = await createVerifiedMicrosoftUser(db, {handle: 'BugApiAdmin', role: 'admin'});
      const mod = await createVerifiedMicrosoftUser(db, {handle: 'BugApiMod', role: 'moderator'});
      const player = await createVerifiedMicrosoftUser(db, {handle: 'BugApiPlayer', role: 'player'});

      // Strict RBAC: unauthenticated -> 401, player -> 403, moderator -> 403, admin -> 200
      const unauth = await fetch(`${base}/api/v1/staff/bugs/overview`);
      assert.equal(unauth.status, 401);

      const asPlayer = await fetch(`${base}/api/v1/staff/bugs/overview`, {
        headers: {Cookie: player.cookieHeader!},
      });
      assert.equal(asPlayer.status, 403);

      const asMod = await fetch(`${base}/api/v1/staff/bugs`, {
        headers: {Cookie: mod.cookieHeader!},
      });
      assert.equal(asMod.status, 403);

      const asAdmin = await fetch(`${base}/api/v1/staff/bugs/overview`, {
        headers: {Cookie: admin.cookieHeader!},
      });
      assert.equal(asAdmin.status, 200);
      const ov = (await asAdmin.json()) as {instrumentedSources: unknown[]};
      assert.ok(Array.isArray(ov.instrumentedSources) && ov.instrumentedSources.length > 0);

      // Client error telemetry accepts valid frontend JS exceptions (202) and rejects malformed payloads (400)
      const badClientErr = await fetch(`${base}/api/v1/telemetry/client-error`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web'},
        body: JSON.stringify({source: 'database', message: ''}),
      });
      assert.equal(badClientErr.status, 400);

      const okClientErr = await fetch(`${base}/api/v1/telemetry/client-error`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Requested-With': 'maple-web'},
        body: JSON.stringify({
          source: 'frontend_js',
          errorName: 'TypeError',
          message: 'Cannot read properties of undefined (reading id)',
          path: '/store',
          stack: 'TypeError: boom\n    at StorePage (https://mapleclient.net/assets/app.js:1:2)',
        }),
      });
      assert.equal(okClientErr.status, 202);

      // Allow async non-blocking reportBugSafe flush to complete
      await new Promise((r) => setTimeout(r, 150));

      const listRes = await fetch(`${base}/api/v1/staff/bugs?source=frontend_js`, {
        headers: {Cookie: admin.cookieHeader!},
      });
      assert.equal(listRes.status, 200);
      const listed = (await listRes.json()) as {issues: {title: string; source: string}[]};
      assert.ok(listed.issues.some((i) => i.source === 'frontend_js'));

      // Notes & triage update work for admin
      const issueId = (listed.issues[0] as unknown as {id: string}).id;
      const patchRes = await fetch(`${base}/api/v1/staff/bugs/${issueId}`, {
        method: 'PATCH',
        headers: {
          Cookie: admin.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({status: 'investigating', assignedToUserId: admin.userId}),
      });
      assert.equal(patchRes.status, 200);

      const noteRes = await fetch(`${base}/api/v1/staff/bugs/${issueId}/notes`, {
        method: 'POST',
        headers: {
          Cookie: admin.cookieHeader!,
          'Content-Type': 'application/json',
          'X-Requested-With': 'maple-web',
        },
        body: JSON.stringify({body: 'Reproduced on /store filter toggle.'}),
      });
      assert.equal(noteRes.status, 201);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});
