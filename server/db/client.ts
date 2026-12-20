import fs from 'node:fs';
import path from 'node:path';
import type {DatabaseSync, SQLInputValue} from 'node:sqlite';
import {Pool} from 'pg';
import type {ServerConfig} from '../config/env.ts';

export type SqlParam = string | number | boolean | null;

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
  ): Promise<{rows: T[]; rowCount?: number | null}>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgPoolClientLike>;
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<{rows: T[]; rowCount?: number | null}>;
  end(): Promise<void>;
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
): SqlExecutor {
  return {
    dialect: 'postgres',
    async queryAll<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T[]> {
      const res = await clientOrPool.query<T>(sql, params);
      return res.rows;
    },
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = [],
    ): Promise<T | null> {
      const res = await clientOrPool.query<T>(sql, params);
      return res.rows[0] ?? null;
    },
    async execute(sql: string, params: SqlParam[] = []): Promise<{rowCount: number}> {
      const res = await clientOrPool.query(sql, params);
      return {rowCount: res.rowCount ?? 0};
    },
  };
}

function createPinnedPostgresDatabase(
  client: PgPoolClientLike,
  onBrokenClient: () => void,
): MapleDatabase {
  const clientExec = createPostgresExecutor(client);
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
        await client.query(isNested ? `RELEASE SAVEPOINT ${savepointName}` : 'COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query(isNested ? `ROLLBACK TO SAVEPOINT ${savepointName}` : 'ROLLBACK');
        } catch {
          onBrokenClient();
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
  const rootExec = createPostgresExecutor(pool);
  return {
    ...rootExec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let destroyClient = false;
      try {
        await client.query('BEGIN');
        const txExec = createPostgresExecutor(client);
        const result = await fn(txExec);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          destroyClient = true;
        }
        throw err;
      } finally {
        client.release(destroyClient ? true : undefined);
      }
    },
    async withStartupLock<T>(fn: (lockedDb: MapleDatabase) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let lockAcquired = false;
      let destroyClient = false;
      try {
        await client.query('SELECT pg_advisory_lock($1, $2)', [
          MAPLE_MIGRATION_LOCK_KEY_1,
          MAPLE_MIGRATION_LOCK_KEY_2,
        ]);
        lockAcquired = true;
        const pinnedDb = createPinnedPostgresDatabase(client, () => {
          destroyClient = true;
        });
        return await fn(pinnedDb);
      } catch (err) {
        if (!lockAcquired) {
          destroyClient = true;
        }
        throw err;
      } finally {
        if (lockAcquired) {
          try {
            await client.query('SELECT pg_advisory_unlock($1, $2)', [
              MAPLE_MIGRATION_LOCK_KEY_1,
              MAPLE_MIGRATION_LOCK_KEY_2,
            ]);
          } catch (unlockErr) {
            destroyClient = true;
            console.error(
              '[Maple DB] Failed to release PostgreSQL migration advisory lock:',
              unlockErr instanceof Error ? unlockErr.message : 'Unknown unlock error',
            );
          }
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
    const pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseSsl ? {rejectUnauthorized: false} : undefined,
      max: maxConnections,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      statement_timeout: 15_000,
      query_timeout: 15_000,
    });
    pool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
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
