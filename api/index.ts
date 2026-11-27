import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Express} from 'express';
import {createMapleApp} from '../server.ts';

let appPromise: Promise<Express> | null = null;

async function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = createMapleApp({skipFrontend: true})
      .then(({app}) => app)
      .catch((error) => {
        appPromise = null;
        throw error;
      });
  }
  return appPromise;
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
    const message = error instanceof Error ? error.message : 'Server initialization failed';
    console.error('[Maple API] Serverless initialization error:', message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: message.includes('SESSION_SECRET')
            ? 'Server session secret is missing or invalid in deployment settings.'
            : 'Authentication service is temporarily unavailable.',
        }),
      );
    }
  }
}
