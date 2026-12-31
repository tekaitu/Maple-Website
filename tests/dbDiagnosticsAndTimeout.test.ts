import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import type {IncomingMessage, ServerResponse} from 'node:http';
import test from 'node:test';
import type {Express} from 'express';
import {
  createPostgresDatabaseFromPool,
  type PgPoolClientLike,
  type PgPoolLike,
  type SqlParam,
} from '../server/db/client.ts';
import {
  classifyPgError,
  extractSafeSqlLabel,
  formatDbLogEvent,
  normalizePostgresSslConnection,
  redactSensitiveText,
  sanitizeRequestPathname,
  withTimeout,
} from '../server/db/dbDiagnostics.ts';
import {MIGRATION_REGISTRY, runStartupMigrationsAndSeed} from '../server/db/migrations.ts';
import {createVercelHandler} from '../server/vercel-entry.ts';

test('redactSensitiveText and formatDbLogEvent never leak credentials or tokens', () => {
  const secretUrl = 'postgresql://maple_admin:Sup3rS3cretPass!@ep-test-pooler.us-west-2.aws.neon.tech/neondb?sslmode=require';
  const raw = `connect failed for ${secretUrl} token=abc12345 Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig password="my secret"`;
  const redacted = redactSensitiveText(raw);

  assert.ok(!redacted.includes('Sup3rS3cretPass'));
  assert.ok(!redacted.includes('maple_admin'));
  assert.ok(!redacted.includes('abc12345'));
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!redacted.includes('my secret'));
  assert.ok(redacted.includes('[REDACTED_DATABASE_URL]'));
  assert.ok(redacted.includes('Bearer [REDACTED]'));

  const formatted = formatDbLogEvent({
    event: 'db_query',
    op: extractSafeSqlLabel("SELECT * FROM maple_users WHERE email = 'user@example.com'"),
    durationMs: 1842.4,
    message: raw,
  });
  assert.ok(!formatted.includes('Sup3rS3cretPass'));
  assert.ok(!formatted.includes('user@example.com'));
  const parsed = JSON.parse(formatted) as {op: string; durationMs: number};
  assert.equal(parsed.op, 'SELECT maple_users');
  assert.equal(parsed.durationMs, 1842);
});

test('extractSafeSqlLabel extracts short labels without literals', () => {
  assert.equal(extractSafeSqlLabel('SELECT pg_advisory_lock($1, $2)'), 'PG_ADVISORY_LOCK');
  assert.equal(extractSafeSqlLabel('SELECT pg_advisory_unlock($1, $2)'), 'PG_ADVISORY_UNLOCK');
  assert.equal(extractSafeSqlLabel('ROLLBACK'), 'ROLLBACK');
  assert.equal(extractSafeSqlLabel("UPDATE store_cosmetic_catalog SET name = 'secret'"), 'UPDATE store_cosmetic_catalog');
  assert.equal(extractSafeSqlLabel('INSERT INTO schema_migrations (version) VALUES ($1)'), 'INSERT schema_migrations');
});

test('classifyPgError categorizes timeouts and broken connections accurately', () => {
  assert.deepEqual(classifyPgError(new Error('Query read timeout')).timeoutCategory, 'query_timeout');
  assert.equal(classifyPgError(new Error('Query read timeout')).isBrokenConnection, true);

  const stmtErr = Object.assign(new Error('canceling statement due to statement timeout'), {code: '57014'});
  assert.equal(classifyPgError(stmtErr).timeoutCategory, 'statement_timeout');
  assert.equal(classifyPgError(stmtErr).isBrokenConnection, false);

  const lockErr = Object.assign(new Error('canceling statement due to lock timeout'), {code: '55P03'});
  assert.equal(classifyPgError(lockErr).timeoutCategory, 'lock_timeout');

  const connTimeoutErr = new Error('Connection terminated due to connection timeout');
  assert.equal(classifyPgError(connTimeoutErr).timeoutCategory, 'connect_timeout');
  assert.equal(classifyPgError(connTimeoutErr).isBrokenConnection, true);

  const connResetErr = Object.assign(new Error('read ECONNRESET'), {code: 'ECONNRESET'});
  assert.equal(classifyPgError(connResetErr).timeoutCategory, 'connection_error');
  assert.equal(classifyPgError(connResetErr).isBrokenConnection, true);

  const uniqueErr = Object.assign(new Error('duplicate key value violates unique constraint'), {code: '23505'});
  assert.equal(classifyPgError(uniqueErr).timeoutCategory, null);
  assert.equal(classifyPgError(uniqueErr).isBrokenConnection, false);
});

test('normalizePostgresSslConnection upgrades legacy sslmode to verify-full without weakening TLS', () => {
  const reqUrl = 'postgresql://u:p@ep-demo.neon.tech/neondb?sslmode=require';
  const normalized = normalizePostgresSslConnection(reqUrl, true);
  assert.equal(normalized.sslModeNormalized, true);
  assert.equal(normalized.sslMode, 'verify-full');
  assert.equal(normalized.ssl, undefined);
  assert.ok(normalized.connectionString.includes('sslmode=verify-full'));

  const verifyFullUrl = 'postgresql://u:p@ep-demo.neon.tech/neondb?sslmode=verify-full';
  const unchanged = normalizePostgresSslConnection(verifyFullUrl, true);
  assert.equal(unchanged.sslModeNormalized, false);
  assert.equal(unchanged.sslMode, 'verify-full');
  assert.equal(unchanged.ssl, undefined);

  const noModeUrl = 'postgresql://u:p@ep-demo.neon.tech/neondb';
  const strictTls = normalizePostgresSslConnection(noModeUrl, true);
  assert.deepEqual(strictTls.ssl, {rejectUnauthorized: true});

  const disabled = normalizePostgresSslConnection(noModeUrl, false);
  assert.equal(disabled.ssl, undefined);
  assert.equal(disabled.connectionString, noModeUrl);

  const malformed = normalizePostgresSslConnection('not-a-valid-url', true);
  assert.deepEqual(malformed.ssl, {rejectUnauthorized: true});
});

test('transaction skips ROLLBACK and destroys client on query timeout or broken connection', async () => {
  const queries: string[] = [];
  const releases: Array<Error | boolean | undefined> = [];
  let mode: 'timeout' | 'reset' | 'constraint' = 'timeout';

  const pool: PgPoolLike = {
    async connect(): Promise<PgPoolClientLike> {
      return {
        async query(sql: string) {
          queries.push(sql);
          if (sql === 'SELECT 1') {
            if (mode === 'timeout') {
              throw new Error('Query read timeout');
            }
            if (mode === 'reset') {
              throw Object.assign(new Error('read ECONNRESET'), {code: 'ECONNRESET'});
            }
            throw Object.assign(new Error('unique violation'), {code: '23505'});
          }
          return {rows: [], rowCount: 0};
        },
        release(err?: Error | boolean) {
          releases.push(err);
        },
      };
    },
    async query() {
      return {rows: [], rowCount: 0};
    },
    async end() {},
  };

  const db = createPostgresDatabaseFromPool(pool);

  mode = 'timeout';
  await assert.rejects(() => db.transaction((tx) => tx.queryOne('SELECT 1')), /Query read timeout/);
  assert.deepEqual(queries, ['BEGIN', 'SELECT 1']);
  assert.deepEqual(releases, [true]);

  queries.length = 0;
  releases.length = 0;
  mode = 'reset';
  await assert.rejects(() => db.transaction((tx) => tx.queryOne('SELECT 1')), /ECONNRESET/);
  assert.deepEqual(queries, ['BEGIN', 'SELECT 1']);
  assert.deepEqual(releases, [true]);

  queries.length = 0;
  releases.length = 0;
  mode = 'constraint';
  await assert.rejects(() => db.transaction((tx) => tx.queryOne('SELECT 1')), /unique violation/);
  assert.deepEqual(queries, ['BEGIN', 'SELECT 1', 'ROLLBACK']);
  assert.deepEqual(releases, [undefined]);
});

test('withStartupLock destroys client when pg_advisory_unlock returns false', async () => {
  const releases: Array<Error | boolean | undefined> = [];
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (msg?: unknown) => {
    warnings.push(String(msg ?? ''));
  };

  try {
    const pool: PgPoolLike = {
      async connect(): Promise<PgPoolClientLike> {
        return {
          async query<T extends Record<string, unknown>>(sql: string) {
            if (sql.includes('pg_advisory_lock')) {
              return {rows: [{pg_advisory_lock: ''}] as unknown as T[], rowCount: 1};
            }
            if (sql.includes('pg_advisory_unlock')) {
              return {rows: [{pg_advisory_unlock: false}] as unknown as T[], rowCount: 1};
            }
            return {rows: [], rowCount: 0};
          },
          release(err?: Error | boolean) {
            releases.push(err);
          },
        };
      },
      async query() {
        return {rows: [], rowCount: 0};
      },
      async end() {},
    };

    const db = createPostgresDatabaseFromPool(pool);
    await db.withStartupLock!(async () => 'ok');
    assert.deepEqual(releases, [true]);
    assert.ok(warnings.some((w) => w.includes('pg_advisory_unlock_returned_false')));
  } finally {
    console.warn = origWarn;
  }
});

test('runStartupMigrationsAndSeed skips advisory lock on ready fast path and locks when work is pending', async () => {
  let lockCalls = 0;
  const allVersions = MIGRATION_REGISTRY.map((m) => ({version: m.version}));
  let versionsToReturn = allVersions;
  let badgeTableExists = true;
  let readyCheckResult = true;

  const db = {
    dialect: 'postgres' as const,
    async queryAll<T extends Record<string, unknown>>(sql: string) {
      if (sql.includes('FROM schema_migrations')) {
        return versionsToReturn as unknown as T[];
      }
      return [] as T[];
    },
    async queryOne<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]) {
      if (sql.includes('information_schema.tables')) {
        const tableName = String(params?.[0] ?? '');
        if (tableName === 'maple_badge_catalog' && !badgeTableExists) return null;
        return {ok: 1} as unknown as T;
      }
      if (sql.includes('information_schema.columns')) {
        return (badgeTableExists ? {column_name: 'id'} : null) as unknown as T | null;
      }
      if (sql.includes('FROM pg_indexes')) {
        return (badgeTableExists ? {indexname: String(params?.[0] ?? 'ready_index')} : null) as unknown as T | null;
      }
      if (sql.includes('FROM support_categories')) {
        return {require_auth: 1} as unknown as T;
      }
      if (sql.includes('FROM cosmetic_catalog_state')) {
        return {state_key: 'cosmetics'} as unknown as T;
      }
      return null;
    },
    async execute(_sql: string, _params?: SqlParam[]) {
      return {rowCount: 0};
    },
    async transaction<T>(fn: (tx: typeof db) => Promise<T>) {
      return fn(db);
    },
    async withStartupLock<T>(fn: (lockedDb: typeof db) => Promise<T>) {
      lockCalls += 1;
      return fn(db);
    },
    async close() {},
  };

  // Fast path: all migrations recorded + badge table exists + seed ready -> 0 lock calls
  const appliedFast = await runStartupMigrationsAndSeed(
    db,
    async () => {
      throw new Error('seedFn should not run on fast path');
    },
    {isReadyCheck: async () => readyCheckResult},
  );
  assert.deepEqual(appliedFast, []);
  assert.equal(lockCalls, 0);

  // Missing seed -> must acquire lock
  readyCheckResult = false;
  let seedRan = false;
  await runStartupMigrationsAndSeed(
    db,
    async () => {
      seedRan = true;
    },
    {isReadyCheck: async () => readyCheckResult},
  );
  assert.equal(lockCalls, 1);
  assert.equal(seedRan, true);

  // Missing migration -> must acquire lock
  readyCheckResult = true;
  versionsToReturn = allVersions.slice(1);
  await runStartupMigrationsAndSeed(
    db,
    async () => {},
    {isReadyCheck: async () => readyCheckResult},
  );
  assert.equal(lockCalls, 2);

  // Legacy 0020+ stamp without maple_badge_catalog -> must NOT take fast path
  versionsToReturn = allVersions;
  badgeTableExists = false;
  await runStartupMigrationsAndSeed(
    db,
    async () => {},
    {isReadyCheck: async () => true},
  );
  assert.equal(lockCalls, 3);
});

function createMockReqRes(method: string, url: string) {
  const req = {method, url} as IncomingMessage;
  const emitter = new EventEmitter();
  let body = '';
  const headers: Record<string, string> = {};
  const res = Object.assign(emitter, {
    statusCode: 200,
    headersSent: false,
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = val;
    },
    end(chunk?: string) {
      this.headersSent = true;
      if (chunk) body += chunk;
      this.emit('finish');
    },
  }) as unknown as ServerResponse;
  return {
    req,
    res,
    getBody: () => body,
    getHeaders: () => headers,
  };
}

test('createVercelHandler times out stalled init, resets cache, closes orphaned db, and recovers', async () => {
  const logs: string[] = [];
  let attempt = 0;
  let orphanedDbClosed = false;
  let releaseFirstInit!: () => void;

  const handler = createVercelHandler({
    initTimeoutMs: 50,
    requestTimeoutMs: 100,
    log: (_lvl, line) => logs.push(line),
    createApp: async () => {
      attempt += 1;
      if (attempt === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstInit = resolve;
        });
        return {
          app: ((_req, res) => {
            res.statusCode = 200;
            res.end('stale');
          }) as Express,
          db: {
            async close() {
              orphanedDbClosed = true;
            },
          },
        };
      }
      return {
        app: ((_req, res) => {
          res.statusCode = 200;
          res.end(JSON.stringify({ok: true}));
        }) as Express,
      };
    },
  });

  // 1st request hits stalled init -> 504 INIT_TIMEOUT, query string stripped from logs
  const r1 = createMockReqRes('GET', '/api/v1/auth/me?token=supersecret');
  await handler(r1.req, r1.res);
  assert.equal(r1.res.statusCode, 504);
  assert.equal(JSON.parse(r1.getBody()).code, 'INIT_TIMEOUT');
  assert.ok(logs.every((l) => !l.includes('supersecret')));
  assert.equal(sanitizeRequestPathname('/api/v1/auth/me?token=supersecret'), '/api/v1/auth/me');

  // Release stalled first init; its orphaned DB must be closed cleanly
  releaseFirstInit();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(orphanedDbClosed, true);

  // 2nd request retries cleanly and succeeds
  const r2 = createMockReqRes('GET', '/api/v1/store/cosmetics');
  await handler(r2.req, r2.res);
  assert.equal(r2.res.statusCode, 200);
  assert.deepEqual(JSON.parse(r2.getBody()), {ok: true});
});

test('createVercelHandler bounds stalled request handlers with 504 REQUEST_TIMEOUT', async () => {
  const logs: string[] = [];
  const handler = createVercelHandler({
    initTimeoutMs: 500,
    requestTimeoutMs: 50,
    log: (_lvl, line) => logs.push(line),
    createApp: async () => ({
      app: (() => {
        // Intentionally hang without ending response
      }) as Express,
    }),
  });

  const {req, res, getBody} = createMockReqRes('GET', '/api/v1/client/social/events?after=123&secret=xyz');
  await handler(req, res);
  assert.equal(res.statusCode, 504);
  assert.equal(JSON.parse(getBody()).code, 'REQUEST_TIMEOUT');
  assert.ok(logs.some((l) => l.includes('request_timeout')));
  assert.ok(logs.every((l) => !l.includes('xyz')));
});

test('withTimeout rejects with ETIMEDOUT and resolves cleanly before deadline', async () => {
  const fast = await withTimeout(Promise.resolve('done'), 100, 'fast timeout');
  assert.equal(fast, 'done');

  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 30, 'slow op timed out'),
    (err: unknown) =>
      err instanceof Error &&
      err.message === 'slow op timed out' &&
      (err as {code?: string}).code === 'ETIMEDOUT',
  );
});
