import path from 'node:path';
import {build} from 'esbuild';

const outfile = path.resolve(process.cwd(), 'api', '_server.cjs');

await build({
  entryPoints: [path.resolve(process.cwd(), 'server', 'vercel-entry.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['node:sqlite', 'pg-native'],
  logLevel: 'info',
});
