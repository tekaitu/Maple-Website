import 'dotenv/config';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Express} from 'express';
import {createMapleApiApp} from './app.ts';
import type {MapleDatabase} from './db/client.ts';
import {
  classifyPgError,
  redactSensitiveText,
  sanitizeRequestPathname,
  withTimeout,
} from './db/dbDiagnostics.ts';

const DEFAULT_INIT_TIMEOUT_MS = 25_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 28_000;
const DEFAULT_SLOW_REQUEST_MS = 2_000;

export interface VercelHandlerDependencies {
  createApp?: () => Promise<{app: Express; db?: Pick<MapleDatabase, 'close'>}>;
  initTimeoutMs?: number;
  requestTimeoutMs?: number;
  slowRequestMs?: number;
  log?: (level: 'warn' | 'error', line: string) => void;
}

function parseBoundedTimeoutMs(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.max(min, Math.min(max, parsed));
}

function toSafeInitErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('SESSION_SECRET')) {
    return 'Server session secret (SESSION_SECRET) is missing or insecure in deployment settings.';
  }
  if (message.includes('DATABASE_URL')) {
    return 'PostgreSQL DATABASE_URL is missing or invalid in Vercel deployment settings.';
  }
  if (
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|timeout|password authentication failed|pg_hba|SSL|database/i.test(
      message,
    )
  ) {
    return 'Database connection failed. Check DATABASE_URL and database SSL settings.';
  }
  return 'Authentication service is temporarily unavailable. Check server logs.';
}

export function createVercelHandler(deps: VercelHandlerDependencies = {}) {
  const createApp = deps.createApp ?? (() => createMapleApiApp());
  const initTimeoutMs =
    deps.initTimeoutMs ??
    parseBoundedTimeoutMs(process.env.MAPLE_INIT_TIMEOUT_MS, DEFAULT_INIT_TIMEOUT_MS, 1_000, 60_000);
  const requestTimeoutMs =
    deps.requestTimeoutMs ??
    parseBoundedTimeoutMs(
      process.env.MAPLE_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
      1_000,
      60_000,
    );
  const slowRequestMs = deps.slowRequestMs ?? DEFAULT_SLOW_REQUEST_MS;
  const log =
    deps.log ??
    ((level, line) => {
      if (level === 'error') {
        console.error(line);
      } else {
        console.warn(line);
      }
    });

  let appPromise: Promise<Express> | null = null;
  let activeGeneration = 0;

  async function getApp(): Promise<{app: Express; initMs: number}> {
    const startedAt = performance.now();
    if (!appPromise) {
      const generation = ++activeGeneration;
      const rawInit = createApp().then(({app, db}) => {
        if (generation !== activeGeneration) {
          // A previous init attempt timed out and was abandoned; close orphaned pool safely.
          if (db) {
            void withTimeout(db.close(), 3_000, 'Orphaned db close timeout').catch(() => {});
          }
          const staleErr = new Error('Stale server initialization completed after timeout.');
          (staleErr as {code?: string}).code = 'ETIMEDOUT';
          throw staleErr;
        }
        return app;
      });
      const wrapped = withTimeout(
        rawInit,
        initTimeoutMs,
        `Maple API startup initialization timed out after ${initTimeoutMs}ms.`,
      ).catch((error) => {
        if (generation === activeGeneration) {
          activeGeneration += 1;
          appPromise = null;
        }
        throw error;
      });
      appPromise = wrapped;
    }
    const app = await appPromise;
    return {app, initMs: performance.now() - startedAt};
  }

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reqStartedAt = performance.now();
    const method = req.method ?? 'GET';
    const pathname = sanitizeRequestPathname(req.url);
    let initMs = 0;

    try {
      const resolved = await getApp();
      initMs = resolved.initMs;
      const {app} = resolved;

      await new Promise<void>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          res.removeListener('finish', finish);
          res.removeListener('close', finish);
          const totalMs = performance.now() - reqStartedAt;
          if (totalMs >= slowRequestMs || res.statusCode >= 500) {
            log(
              res.statusCode >= 500 ? 'error' : 'warn',
              JSON.stringify({
                source: 'maple-api',
                event: 'request_timing',
                method,
                pathname,
                statusCode: res.statusCode,
                initMs: Math.round(initMs),
                totalMs: Math.round(totalMs),
              }),
            );
          }
          resolve();
        };

        timer = setTimeout(() => {
          if (settled) return;
          const totalMs = performance.now() - reqStartedAt;
          log(
            'error',
            JSON.stringify({
              source: 'maple-api',
              event: 'request_timeout',
              method,
              pathname,
              headersSent: res.headersSent,
              initMs: Math.round(initMs),
              totalMs: Math.round(totalMs),
              requestTimeoutMs,
            }),
          );
          if (!res.headersSent) {
            res.statusCode = 504;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                ok: false,
                error: 'Request timed out. Please retry.',
                code: 'REQUEST_TIMEOUT',
              }),
            );
          }
          finish();
        }, requestTimeoutMs);

        res.once('finish', finish);
        res.once('close', finish);
        app(req as unknown as Parameters<Express>[0], res as unknown as Parameters<Express>[1]);
      });
    } catch (error) {
      const totalMs = performance.now() - reqStartedAt;
      const classified = classifyPgError(error);
      const isTimeout = classified.timeoutCategory === 'connect_timeout';
      log(
        'error',
        JSON.stringify({
          source: 'maple-api',
          event: 'init_error',
          method,
          pathname,
          initMs: Math.round(totalMs),
          pgCode: classified.pgCode,
          timeoutCategory: classified.timeoutCategory,
          message: redactSensitiveText(classified.message),
        }),
      );
      if (!res.headersSent) {
        res.statusCode = isTimeout ? 504 : 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: false,
            error: toSafeInitErrorMessage(error),
            code: isTimeout ? 'INIT_TIMEOUT' : 'INIT_ERROR',
          }),
        );
      }
    }
  };
}

const handler = createVercelHandler();
export default handler;
