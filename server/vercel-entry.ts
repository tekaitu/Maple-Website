import 'dotenv/config';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Express} from 'express';
import {createMapleApiApp} from './app.ts';

let appPromise: Promise<Express> | null = null;

async function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = createMapleApiApp()
      .then(({app}) => app)
      .catch((error) => {
        appPromise = null;
        throw error;
      });
  }
  return appPromise;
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

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const app = await getApp();
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      res.once('finish', finish);
      res.once('close', finish);
      app(req as unknown as Parameters<Express>[0], res as unknown as Parameters<Express>[1]);
    });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Unknown initialization error';
    console.error('[Maple API] Serverless initialization error:', rawMessage);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: toSafeInitErrorMessage(error),
        }),
      );
    }
  }
}
