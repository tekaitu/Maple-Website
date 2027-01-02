import fs from 'node:fs';
import path from 'node:path';
import type {DatabaseSync, SQLInputValue} from 'node:sqlite';
import {Pool} from 'pg';
import type {ServerConfig} from '../config/env.ts';
import {
  classifyPgError,
  emitSafeDbDiagnostic,
  extractSafeSqlLabel,
  normalizePostgresSslConnection,
  shouldEmitDbDiagnostic,
  type SafePoolSnapshot,
} from './dbDiagnostics.ts';

export type SqlParam = string | number | boolean | null;

export interface DbErrorReportEvent {
  event: 'db_connect' | 'db_query' | 'db_pool_error';
  op?: string;
  pgCode?: string | null;
  timeoutCategory?: string | null;
  message: string;
}

type DbErrorReporter = (event: DbErrorReportEvent) => void;
let registeredDbErrorReporter: DbErrorReporter | null = null;

export function setDbErrorReporter(reporter: DbErrorReporter | null): void {
  registeredDbErrorReporter = reporter;
}

function notifyDbErrorReporter(event: DbErrorReportEvent): void {
  if (!registeredDbErrorReporter) return;
  try {
    registeredDbErrorReporter(event);
  } catch {
    // Monitoring hook must never interfere with database error propagation.
  }
}

export interface SqlExecutor {
  readonly dialect: 'sqlite' | 'postgres';
  queryAll<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<{rowCount: number}>;
}

export interface MapleDatabase extends SqlExecutor {
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  withStartupLock?<T>(fn: (lockedDb: MapleDatabase) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface PgPoolClientLike {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<{rows: T[]; rowCount?: number | null; command?: string}>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  readonly totalCount?: number;
  readonly idleCount?: number;
  readonly waitingCount?: number;
  connect(): Promise<PgPoolClientLike>;
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<{rows: T[]; rowCount?: number | null}>;
  end(): Promise<void>;
}

function getPoolSnapshot(pool: PgPoolLike): SafePoolSnapshot | undefined {
  if (
    typeof pool.totalCount !== 'number' &&
    typeof pool.idleCount !== 'number' &&
    typeof pool.waitingCount !== 'number'
  ) {
    return undefined;
  }
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}

async function connectWithDiagnostics(
  pool: PgPoolLike,
  op: 'tx' | 'startup_lock',
): Promise<{client: PgPoolClientLike; connectMs: number}> {
  const startedAt = performance.now();
  try {
    const client = await pool.connect();
    const connectMs = performance.now() - startedAt;
    if (shouldEmitDbDiagnostic('db_connect', connectMs, false)) {
      emitSafeDbDiagnostic('warn', {
        event: 'db_connect',
        op,
        connectMs,
        pool: getPoolSnapshot(pool),
      });
    }
    return {client, connectMs};
  } catch (err) {
    const connectMs = performance.now() - startedAt;
    const classified = classifyPgError(err);
    emitSafeDbDiagnostic('error', {
      event: 'db_connect',
      op,
      connectMs,
      pgCode: classified.pgCode,
      timeoutCategory: classified.timeoutCategory,
      pool: getPoolSnapshot(pool),
      message: classified.message,
    });
    notifyDbErrorReporter({
      event: 'db_connect',
      op,
      pgCode: classified.pgCode,
      timeoutCategory: classified.timeoutCategory,
      message: classified.message,
    });
    throw err;
  }
}

// Fixed 32-bit int pair ('Mapl', 'Migr') for PostgreSQL session-level advisory lock.
export const MAPLE_MIGRATION_LOCK_KEY_1 = 0x4d61706c;
export const MAPLE_MIGRATION_LOCK_KEY_2 = 0x4d696772;

// In-process serialization queues for local SQLite development.
// NOTE: This serializes concurrent startup/migration callers within a single Node.js
// process (including shared file paths) and is NOT a cross-process filesystem lock.
const sqliteInProcessLockQueues = new Map<string, Promise<void>>();

async function runWithInProcessQueue<T>(
  queueKey: string | null,
  getFallbackTail: () => Promise<void>,
  setFallbackTail: (next: Promise<void>) => void,
  fn: () => Promise<T>,
): Promise<T> {
  const prevTail = queueKey
    ? (sqliteInProcessLockQueues.get(queueKey) ?? Promise.resolve())
    : getFallbackTail();

  let releaseCurrent!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const nextTail = prevTail.catch(() => undefined).then(() => currentGate);
  if (queueKey) {
    sqliteInProcessLockQueues.set(queueKey, nextTail);
  } else {
    setFallbackTail(nextTail);
  }

  await prevTail.catch(() => undefined);
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (queueKey && sqliteInProcessLockQueues.get(queueKey) === nextTail) {
      sqliteInProcessLockQueues.delete(queueKey);
    }
  }
}

function convertPostgresPlaceholdersToSqlite(
  sql: string,
  params: SqlParam[],
): {sql: string; params: SQLInputValue[]} {
  const expanded: SQLInputValue[] = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_match, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10) - 1;
    const raw = idx >= 0 && idx < params.length ? params[idx] : null;
    if (typeof raw === 'boolean') {
      expanded.push(raw ? 1 : 0);
    } else {
      expanded.push(raw as SQLInputValue);
    }
    return '?';
  });
  return {sql: convertedSql, params: expanded};
}

function createSqliteExecutor(getDb: () => Promise<DatabaseSync>): SqlExecutor {
  return {
    dialect: 'sqlite',
    async queryAll<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T[]> {
      const db = await getDb();
      const prepared = convertPostgresPlaceholdersToSqlite(sql, params);
      const stmt = db.prepare(prepared.sql);
      return stmt.all(...prepared.params) as T[];
    },
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T | null> {
      const db = await getDb();
      const prepared = convertPostgresPlaceholdersToSqlite(sql, params);
      const stmt = db.prepare(prepared.sql);
      const row = stmt.get(...prepared.params) as T | undefined;
      return row ?? null;
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<{rowCount: number}> {
      const db = await getDb();
      const prepared = convertPostgresPlaceholdersToSqlite(sql, params);
      const stmt = db.prepare(prepared.sql);
      const result = stmt.run(...prepared.params);
      return {rowCount: Number(result.changes ?? 0)};
    },
  };
}

function createPostgresExecutor(
  clientOrPool: Pick<PgPoolLike, 'query'> | Pick<PgPoolClientLike, 'query'>,
  poolForMetrics?: PgPoolLike,
): SqlExecutor {
  const runQuery = async <T extends Record<string, unknown>>(
    sql: string,
    params: SqlParam[],
  ): Promise<{rows: T[]; rowCount?: number | null}> => {
    const startedAt = performance.now();
    try {
      const res = await clientOrPool.query<T>(sql, params);
      const durationMs = performance.now() - startedAt;
      if (shouldEmitDbDiagnostic('db_query', durationMs, false)) {
        emitSafeDbDiagnostic('warn', {
          event: 'db_query',
          op: extractSafeSqlLabel(sql),
          durationMs,
          pool: poolForMetrics ? getPoolSnapshot(poolForMetrics) : undefined,
        });
      }
      return res;
    } catch (err) {
      const durationMs = performance.now() - startedAt;
      const classified = classifyPgError(err);
      if (classified.timeoutCategory || classified.isBrokenConnection) {
        emitSafeDbDiagnostic('error', {
          event: 'db_query',
          op: extractSafeSqlLabel(sql),
          durationMs,
          pgCode: classified.pgCode,
          timeoutCategory: classified.timeoutCategory,
          pool: poolForMetrics ? getPoolSnapshot(poolForMetrics) : undefined,
          message: classified.message,
        });
      }
      // Never recursively report failures from bug-tracker tables or routine unique/check violations.
      const isExpectedConstraintError =
        classified.pgCode === '23505' ||
        classified.pgCode === '23503' ||
        classified.pgCode === '23514' ||
        classified.pgCode === '22P02';
      if (!isExpectedConstraintError && !/maple_bug_/i.test(sql)) {
        notifyDbErrorReporter({
          event: 'db_query',
          op: extractSafeSqlLabel(sql),
          pgCode: classified.pgCode,
          timeoutCategory: classified.timeoutCategory,
          message: classified.message,
        });
      }
      throw err;
    }
  };

  return {
    dialect: 'postgres',
    async queryAll<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T[]> {
      const res = await runQuery<T>(sql, params);
      return res.rows;
    },
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T | null> {
      const res = await runQuery<T>(sql, params);
      return res.rows[0] ?? null;
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<{rowCount: number}> {
      const res = await runQuery(sql, params);
      return {rowCount: res.rowCount ?? 0};
    },
  };
}

/**
 * PostgreSQL answers COMMIT with ROLLBACK when an earlier statement in the transaction failed,
 * even if the caller caught that error. Without this check the caller would report success
 * although nothing was saved.
 */
async function commitOrThrow(client: PgPoolClientLike): Promise<void> {
  const res = await client.query('COMMIT');
  if (res?.command === 'ROLLBACK') {
    throw new Error('Transaction was rolled back because an earlier statement in it failed.');
  }
}

function createPinnedPostgresDatabase(
  client: PgPoolClientLike,
  onBrokenClient: () => void,
  poolForMetrics?: PgPoolLike,
): MapleDatabase {
  const clientExec = createPostgresExecutor(client, poolForMetrics);
  let txDepth = 0;

  const pinnedDb: MapleDatabase = {
    ...clientExec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const isNested = txDepth > 0;
      const savepointName = `maple_sp_${txDepth}`;
      txDepth += 1;
      try {
        await client.query(isNested ? `SAVEPOINT ${savepointName}` : 'BEGIN');
        const result = await fn(clientExec);
        if (isNested) {
          await client.query(`RELEASE SAVEPOINT ${savepointName}`);
        } else {
          await commitOrThrow(client);
        }
        return result;
      } catch (err) {
        const classified = classifyPgError(err);
        if (classified.isBrokenConnection || classified.timeoutCategory === 'query_timeout') {
          onBrokenClient();
        } else {
          try {
            await client.query(isNested ? `ROLLBACK TO SAVEPOINT ${savepointName}` : 'ROLLBACK');
          } catch {
            onBrokenClient();
          }
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },
    async withStartupLock<T>(fn: (lockedDb: MapleDatabase) => Promise<T>): Promise<T> {
      // Already executing on the pinned session holding the advisory lock; avoid nested lock calls.
      return fn(pinnedDb);
    },
    async close(): Promise<void> {
      // Lifecycle is managed by the outer pool/caller.
    },
  };

  return pinnedDb;
}

export function createPostgresDatabaseFromPool(pool: PgPoolLike): MapleDatabase {
  const rootExec = createPostgresExecutor(pool, pool);
  return {
    ...rootExec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const {client, connectMs} = await connectWithDiagnostics(pool, 'tx');
      const txStartedAt = performance.now();
      let destroyClient = false;
      try {
        await client.query('BEGIN');
        const txExec = createPostgresExecutor(client, pool);
        const result = await fn(txExec);
        await commitOrThrow(client);
        const durationMs = performance.now() - txStartedAt;
        if (shouldEmitDbDiagnostic('db_tx', durationMs, false)) {
          emitSafeDbDiagnostic('warn', {
            event: 'db_tx',
            op: 'transaction',
            connectMs,
            durationMs,
            pool: getPoolSnapshot(pool),
          });
        }
        return result;
      } catch (err) {
        const durationMs = performance.now() - txStartedAt;
        const classified = classifyPgError(err);
        const skipRollback =
          classified.isBrokenConnection || classified.timeoutCategory === 'query_timeout';
        if (skipRollback) {
          // Do not issue ROLLBACK on a timed-out or broken socket; it can stall for another
          // query_timeout while holding a pool slot. Destroy the client instead.
          destroyClient = true;
        } else {
          try {
            await client.query('ROLLBACK');
          } catch {
            destroyClient = true;
          }
        }
        if (skipRollback || classified.timeoutCategory) {
          emitSafeDbDiagnostic('error', {
            event: 'db_tx',
            op: 'transaction',
            connectMs,
            durationMs,
            pgCode: classified.pgCode,
            timeoutCategory: classified.timeoutCategory,
            skippedRollback: skipRollback,
            pool: getPoolSnapshot(pool),
            message: classified.message,
          });
        }
        throw err;
      } finally {
        client.release(destroyClient ? true : undefined);
      }
    },
    async withStartupLock<T>(fn: (lockedDb: MapleDatabase) => Promise<T>): Promise<T> {
      const {client, connectMs} = await connectWithDiagnostics(pool, 'startup_lock');
      const lockWaitStartedAt = performance.now();
      let lockWaitMs = 0;
      let holdStartedAt = 0;
      let lockAcquired = false;
      let destroyClient = false;
      try {
        await client.query('SELECT pg_advisory_lock($1, $2)', [
          MAPLE_MIGRATION_LOCK_KEY_1,
          MAPLE_MIGRATION_LOCK_KEY_2,
        ]);
        lockWaitMs = performance.now() - lockWaitStartedAt;
        holdStartedAt = performance.now();
        lockAcquired = true;
        const pinnedDb = createPinnedPostgresDatabase(
          client,
          () => {
            destroyClient = true;
          },
          pool,
        );
        return await fn(pinnedDb);
      } catch (err) {
        if (!lockAcquired) {
          lockWaitMs = performance.now() - lockWaitStartedAt;
          destroyClient = true;
        } else {
          const classified = classifyPgError(err);
          if (classified.isBrokenConnection || classified.timeoutCategory === 'query_timeout') {
            destroyClient = true;
          }
        }
        const classified = classifyPgError(err);
        emitSafeDbDiagnostic('error', {
          event: 'db_lock',
          op: lockAcquired ? 'startup_lock_body' : 'startup_lock_acquire',
          connectMs,
          lockWaitMs,
          holdMs: lockAcquired ? performance.now() - holdStartedAt : 0,
          pgCode: classified.pgCode,
          timeoutCategory: classified.timeoutCategory,
          pool: getPoolSnapshot(pool),
          message: classified.message,
        });
        throw err;
      } finally {
        const holdMs = lockAcquired ? performance.now() - holdStartedAt : 0;
        if (lockAcquired && !destroyClient) {
          try {
            const unlockRes = await client.query<{pg_advisory_unlock?: boolean}>(
              'SELECT pg_advisory_unlock($1, $2)',
              [MAPLE_MIGRATION_LOCK_KEY_1, MAPLE_MIGRATION_LOCK_KEY_2],
            );
            if (unlockRes?.rows?.[0]?.pg_advisory_unlock === false) {
              destroyClient = true;
              emitSafeDbDiagnostic('warn', {
                event: 'db_unlock_warning',
                op: 'PG_ADVISORY_UNLOCK',
                reason: 'pg_advisory_unlock_returned_false',
                pool: getPoolSnapshot(pool),
                message:
                  'Advisory unlock returned false; session-level lock may have crossed PgBouncer/transaction pooler backends.',
              });
            }
          } catch (unlockErr) {
            destroyClient = true;
            const classified = classifyPgError(unlockErr);
            emitSafeDbDiagnostic('error', {
              event: 'db_unlock_warning',
              op: 'PG_ADVISORY_UNLOCK',
              pgCode: classified.pgCode,
              timeoutCategory: classified.timeoutCategory,
              pool: getPoolSnapshot(pool),
              message: classified.message,
            });
          }
        }
        if (shouldEmitDbDiagnostic('db_lock', lockWaitMs + holdMs, false)) {
          emitSafeDbDiagnostic('warn', {
            event: 'db_lock',
            op: 'startup_lock',
            connectMs,
            lockWaitMs,
            holdMs,
            pool: getPoolSnapshot(pool),
          });
        }
        try {
          client.release(destroyClient ? true : undefined);
        } catch {
          // Never mask primary error during client cleanup.
        }
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createDatabase(config: ServerConfig): MapleDatabase {
  if (config.databaseRequired && !config.databaseUrl) {
    throw new Error(
      'FATAL: DATABASE_URL is required in Vercel Production and Preview environments. SQLite fallback is disabled.',
    );
  }

  if (config.databaseUrl) {
    const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
    const parsedMax = Number.parseInt(process.env.PG_POOL_MAX ?? '', 10);
    const maxConnections =
      Number.isFinite(parsedMax) && parsedMax >= 1
        ? Math.min(20, parsedMax)
        : isServerless
          ? 5
          : 10;
    const sslConfig = normalizePostgresSslConnection(config.databaseUrl, config.databaseSsl);
    const pool = new Pool({
      connectionString: sslConfig.connectionString,
      ssl: sslConfig.ssl,
      max: maxConnections,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      maxLifetimeSeconds: isServerless ? 300 : 1_800,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      statement_timeout: 15_000,
      query_timeout: 15_000,
      lock_timeout: 5_000,
    });
    pool.on('error', (err) => {
      const classified = classifyPgError(err);
      emitSafeDbDiagnostic('error', {
        event: 'db_pool_error',
        pgCode: classified.pgCode,
        timeoutCategory: classified.timeoutCategory,
        pool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount,
        },
        message: classified.message,
      });
      notifyDbErrorReporter({
        event: 'db_pool_error',
        pgCode: classified.pgCode,
        timeoutCategory: classified.timeoutCategory,
        message: classified.message,
      });
    });
    return createPostgresDatabaseFromPool(pool as unknown as PgPoolLike);
  }

  const sqlitePath = config.sqlitePath;
  if (!sqlitePath) {
    throw new Error(
      'FATAL: SQLite fallback is disabled without a valid sqlitePath. Configure DATABASE_URL for PostgreSQL.',
    );
  }

  let sqlitePromise: Promise<DatabaseSync> | null = null;
  const getSqlite = () => {
    if (!sqlitePromise) {
      sqlitePromise = (async () => {
        const {DatabaseSync} = await import('node:sqlite');
        if (sqlitePath !== ':memory:') {
          fs.mkdirSync(path.dirname(sqlitePath), {recursive: true});
        }
        const sqlite = new DatabaseSync(sqlitePath);
        sqlite.exec('PRAGMA journal_mode = WAL;');
        sqlite.exec('PRAGMA foreign_keys = ON;');
        sqlite.exec('PRAGMA busy_timeout = 5000;');
        return sqlite;
      })();
    }
    return sqlitePromise;
  };

  const rootExec = createSqliteExecutor(getSqlite);
  const queueKey = sqlitePath !== ':memory:' ? path.resolve(sqlitePath) : null;
  let instanceTail: Promise<void> = Promise.resolve();
  let sqliteTxDepth = 0;

  const sqliteDb: MapleDatabase = {
    ...rootExec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const sqlite = await getSqlite();
      const isNested = sqliteTxDepth > 0;
      const savepointName = `maple_sp_${sqliteTxDepth}`;
      sqliteTxDepth += 1;
      try {
        sqlite.exec(isNested ? `SAVEPOINT ${savepointName}` : 'BEGIN IMMEDIATE');
        const result = await fn(rootExec);
        sqlite.exec(isNested ? `RELEASE SAVEPOINT ${savepointName}` : 'COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec(isNested ? `ROLLBACK TO SAVEPOINT ${savepointName}` : 'ROLLBACK');
        } catch {
          // Preserve original error if rollback fails.
        }
        throw err;
      } finally {
        sqliteTxDepth -= 1;
      }
    },
    async withStartupLock<T>(fn: (lockedDb: MapleDatabase) => Promise<T>): Promise<T> {
      return runWithInProcessQueue(
        queueKey,
        () => instanceTail,
        (next) => {
          instanceTail = next;
        },
        async () => {
          const lockedSqliteDb: MapleDatabase = {
            ...sqliteDb,
            async withStartupLock<U>(nestedFn: (innerDb: MapleDatabase) => Promise<U>): Promise<U> {
              // Already holding the in-process serialization lock; avoid deadlock on nested calls.
              return nestedFn(lockedSqliteDb);
            },
            async close(): Promise<void> {
              // Lifecycle is managed by the outer caller.
            },
          };
          return fn(lockedSqliteDb);
        },
      );
    },
    async close(): Promise<void> {
      if (sqlitePromise) {
        const sqlite = await sqlitePromise;
        sqlite.close();
      }
    },
  };

  return sqliteDb;
}
