import fs from 'node:fs';
import path from 'node:path';
import type {DatabaseSync, SQLInputValue} from 'node:sqlite';
import {Pool} from 'pg';
import type {PoolClient} from 'pg';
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
  close(): Promise<void>;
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

function createPostgresExecutor(clientOrPool: Pool | PoolClient): SqlExecutor {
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

export function createDatabase(config: ServerConfig): MapleDatabase {
  if (config.databaseUrl) {
    const pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseSsl ? {rejectUnauthorized: false} : undefined,
      max: 10,
      connectionTimeoutMillis: 15000,
    });
    pool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
    const rootExec = createPostgresExecutor(pool);
    return {
      ...rootExec,
      async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const txExec = createPostgresExecutor(client);
          const result = await fn(txExec);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };
  }

  let sqlitePromise: Promise<DatabaseSync> | null = null;
  const getSqlite = () => {
    if (!sqlitePromise) {
      sqlitePromise = (async () => {
        const {DatabaseSync} = await import('node:sqlite');
        if (config.sqlitePath !== ':memory:') {
          fs.mkdirSync(path.dirname(config.sqlitePath), {recursive: true});
        }
        const sqlite = new DatabaseSync(config.sqlitePath);
        sqlite.exec('PRAGMA journal_mode = WAL;');
        sqlite.exec('PRAGMA foreign_keys = ON;');
        sqlite.exec('PRAGMA busy_timeout = 5000;');
        return sqlite;
      })();
    }
    return sqlitePromise;
  };

  const rootExec = createSqliteExecutor(getSqlite);
  return {
    ...rootExec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const sqlite = await getSqlite();
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(rootExec);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async close(): Promise<void> {
      if (sqlitePromise) {
        const sqlite = await sqlitePromise;
        sqlite.close();
      }
    },
  };
}
