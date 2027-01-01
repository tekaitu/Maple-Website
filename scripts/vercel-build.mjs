import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAPLE_UI_COSMETICS_REVISION = '13dd8648230c5e9785fc32b7d656c48062117c7c';
const MAPLE_MODEL_COMPILER_SHA256 = '8a275de91e95b8cc7f1e32e35bacfec832ded03d6a47b66f1586caed647b0053';

const steps = [
  ['Package the pinned Maple-UI compiler', ['scripts/package-maple-model-compiler.mjs']],
  ['Build the Website with Vite', ['node_modules/vite/bin/vite.js', 'build']],
  ['Bundle the Vercel API', ['scripts/build-vercel-api.mjs']],
];

const env = {
  ...process.env,
  MAPLE_UI_COSMETICS_REVISION,
  MAPLE_MODEL_COMPILER_SHA256,
};

for (const [label, args] of steps) {
  process.stdout.write(`\n==> ${label}\n`);
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
