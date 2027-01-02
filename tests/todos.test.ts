import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {classifyTodoBucket, normalizeTodoDueDate} from '../shared/todos.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'todos-test-session-secret-0123456789abcdef0123456789abcdef',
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

async function reqJson(base: string, cookie: string | null, urlPath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (cookie) headers.set('Cookie', cookie);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${base}${urlPath}`, {...init, headers});
  const text = await res.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return {status: res.status, json};
}

test('To-Do pure logic: date normalization and overdue/upcoming/completed bucket classification', () => {
  const now = Date.parse('2027-01-10T12:00:00.000Z');
  assert.equal(normalizeTodoDueDate('2027-01-15'), '2027-01-15T23:59:59.999Z');
  assert.equal(normalizeTodoDueDate('not-a-date'), 'invalid');
  assert.equal(classifyTodoBucket({status: 'todo', dueAtIso: '2027-01-01T00:00:00.000Z'}, now), 'overdue');
  assert.equal(classifyTodoBucket({status: 'todo', dueAtIso: '2027-01-20T00:00:00.000Z'}, now), 'upcoming');
  assert.equal(classifyTodoBucket({status: 'completed', dueAtIso: '2027-01-01T00:00:00.000Z'}, now), 'completed');
  assert.equal(classifyTodoBucket({status: 'todo', dueAtIso: null}, now), 'no_date');
});

test('Personal To-Do strict isolation (even admins get 404 on another user private task) and CRUD', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const alice = await createVerifiedMicrosoftUser(db, {handle: 'AliceTodo', role: 'player'});
      const bob = await createVerifiedMicrosoftUser(db, {handle: 'BobTodo', role: 'player'});
      const admin = await createVerifiedMicrosoftUser(db, {handle: 'AdminTodo', role: 'admin'});

      // Unauthenticated rejected
      assert.equal((await reqJson(base, null, '/api/v1/todos/personal')).status, 401);

      // Alice creates overdue, upcoming, and completed personal tasks
      const overdueRes = await reqJson(base, alice.cookieHeader!, '/api/v1/todos/personal', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Private secret task',
          description: 'Only Alice should see this',
          priority: 'high',
          dueAt: '2020-01-01',
        }),
      });
      assert.equal(overdueRes.status, 201);
      const privateId = (overdueRes.json.todo as {id: string; bucket: string}).id;
      assert.equal((overdueRes.json.todo as {bucket: string}).bucket, 'overdue');

      const upcomingRes = await reqJson(base, alice.cookieHeader!, '/api/v1/todos/personal', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Future task',
          priority: 'low',
          dueAt: '2099-01-01',
        }),
      });
      assert.equal(upcomingRes.status, 201);
      assert.equal((upcomingRes.json.todo as {bucket: string}).bucket, 'upcoming');

      // Alice updates task to completed
      const doneRes = await reqJson(
        base,
        alice.cookieHeader!,
        `/api/v1/todos/personal/${privateId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status: 'completed'}),
        },
      );
      assert.equal(doneRes.status, 200);
      assert.equal((doneRes.json.todo as {bucket: string}).bucket, 'completed');

      // Neither Bob NOR Admin can list, update, or delete Alice's private task (strict 404 isolation)
      const bobList = await reqJson(base, bob.cookieHeader!, '/api/v1/todos/personal');
      assert.equal((bobList.json.todos as unknown[]).length, 0);

      const adminList = await reqJson(base, admin.cookieHeader!, '/api/v1/todos/personal');
      assert.equal((adminList.json.todos as unknown[]).length, 0);

      const adminProbePatch = await reqJson(
        base,
        admin.cookieHeader!,
        `/api/v1/todos/personal/${privateId}`,
        {method: 'PATCH', body: JSON.stringify({title: 'Hacked'})},
      );
      assert.equal(adminProbePatch.status, 404);

      const bobProbeDelete = await reqJson(
        base,
        bob.cookieHeader!,
        `/api/v1/todos/personal/${privateId}`,
        {method: 'DELETE'},
      );
      assert.equal(bobProbeDelete.status, 404);

      // Personal tasks NEVER leak into staff team task endpoint
      const staffTodos = await reqJson(base, admin.cookieHeader!, '/api/v1/staff/todos');
      assert.equal(staffTodos.status, 200);
      assert.ok(!(staffTodos.json.todos as {id: string}[]).some((t) => t.id === privateId));

      // Alice can delete her own task
      const delOk = await reqJson(
        base,
        alice.cookieHeader!,
        `/api/v1/todos/personal/${privateId}`,
        {method: 'DELETE'},
      );
      assert.equal(delOk.status, 200);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});

test('Staff team To-Do workflows, RBAC, assignment, filters, and internal notes', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const admin = await createVerifiedMicrosoftUser(db, {handle: 'StaffLead', role: 'admin'});
      const mod = await createVerifiedMicrosoftUser(db, {handle: 'ModAssignee', role: 'moderator'});
      const player = await createVerifiedMicrosoftUser(db, {handle: 'PlainPlayer', role: 'player'});

      // Players denied access to staff todos
      assert.equal((await reqJson(base, player.cookieHeader!, '/api/v1/staff/todos')).status, 403);

      // Admin creates a staff task assigned to moderator
      const createRes = await reqJson(base, admin.cookieHeader!, '/api/v1/staff/todos', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Review appeal backlog',
          description: 'Prioritize oldest open appeals.',
          priority: 'urgent',
          assignedToUserId: mod.userId,
          dueAt: '2099-06-01',
        }),
      });
      assert.equal(createRes.status, 201);
      const taskId = (createRes.json.todo as {id: string; assignedToUserId: string}).id;
      assert.equal((createRes.json.todo as {assignedToUserId: string}).assignedToUserId, mod.userId);

      // Moderator cannot create or delete staff tasks
      assert.equal(
        (
          await reqJson(base, mod.cookieHeader!, '/api/v1/staff/todos', {
            method: 'POST',
            body: JSON.stringify({title: 'Unauthorized task'}),
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await reqJson(base, mod.cookieHeader!, `/api/v1/staff/todos/${taskId}`, {
            method: 'DELETE',
          })
        ).status,
        403,
      );

      // Moderator CAN view & update status + add note on their assigned task
      const modPatch = await reqJson(base, mod.cookieHeader!, `/api/v1/staff/todos/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({status: 'in_progress'}),
      });
      assert.equal(modPatch.status, 200);
      assert.equal((modPatch.json.todo as {status: string}).status, 'in_progress');

      // Moderator cannot reassign or rename the task
      const modTitleAttempt = await reqJson(base, mod.cookieHeader!, `/api/v1/staff/todos/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({title: 'Sneaky rename'}),
      });
      assert.equal(modTitleAttempt.status, 403);

      const noteRes = await reqJson(base, mod.cookieHeader!, `/api/v1/staff/todos/${taskId}/notes`, {
        method: 'POST',
        body: JSON.stringify({body: 'Started working through oldest 10 appeals.'}),
      });
      assert.equal(noteRes.status, 201);

      const notesList = await reqJson(base, admin.cookieHeader!, `/api/v1/staff/todos/${taskId}/notes`);
      assert.equal(notesList.status, 200);
      assert.equal((notesList.json.notes as unknown[]).length, 1);

      // Filtering by assignee and priority returns expected row
      const filtered = await reqJson(
        base,
        admin.cookieHeader!,
        `/api/v1/staff/todos?assignedToUserId=${encodeURIComponent(mod.userId)}&priority=urgent`,
      );
      assert.equal((filtered.json.todos as {id: string}[]).length, 1);
      assert.equal((filtered.json.todos as {id: string}[])[0].id, taskId);

      // Admin can delete staff task
      assert.equal(
        (
          await reqJson(base, admin.cookieHeader!, `/api/v1/staff/todos/${taskId}`, {
            method: 'DELETE',
          })
        ).status,
        200,
      );
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  } finally {
    await db.close();
  }
});
