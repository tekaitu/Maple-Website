import {createRequire} from 'node:module';

export const config = {
  api: {
    bodyParser: false,
  },
};

const require = createRequire(import.meta.url);
let cachedHandler = null;

export default async function handler(req, res) {
  try {
    if (!cachedHandler) {
      const loaded = require('./_server.cjs');
      cachedHandler = loaded.default || loaded;
    }
    return await cachedHandler(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Serverless startup failed';
    console.error('[Maple API] Failed to load serverless handler:', message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: 'Authentication server failed to initialize.',
        }),
      );
    }
  }
}
