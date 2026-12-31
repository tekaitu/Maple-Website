import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {isLinuxX64Elf, packageMapleCompiler} from '../scripts/package-maple-model-compiler.mjs';

const revision = 'a'.repeat(40);

function elfFixture() {
  const bytes = Buffer.alloc(96);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1], 0);
  bytes.writeUInt16LE(62, 18);
  bytes.write('pinned fixture compiler artifact', 32);
  return bytes;
}

test('recognizes only little-endian Linux x64 ELF compiler artifacts', () => {
  const bytes = elfFixture();
  assert.equal(isLinuxX64Elf(bytes), true);
  const windows = Buffer.from(bytes);
  windows.writeUInt16LE(0x8664, 18);
  assert.equal(isLinuxX64Elf(windows), false);
  assert.equal(isLinuxX64Elf(Buffer.from('not an executable')), false);
});

test('packages a checksum-pinned compiler and checks its embedded Maple-UI revision', async () => {
  const bytes = elfFixture();
  const sha = createHash('sha256').update(bytes).digest('hex');
  const root = await mkdtemp(path.join(os.tmpdir(), 'maple-compiler-package-'));
  try {
    const result = await packageMapleCompiler({
      root,
      platform: 'linux',
      arch: 'x64',
      env: {VERCEL: '1', MAPLE_UI_COSMETICS_REVISION: revision, MAPLE_MODEL_COMPILER_SHA256: sha},
      fetchImpl: async (url) => ({ok: true, status: 200, url: url.href, arrayBuffer: async () => bytes}),
      runVersionImpl: async () => ({compilerVersion: 1, runtimeModelFormat: 'maple-model-v1', runtimeModelVersion: 1, sourceRevision: revision}),
    });
    assert.equal(result.packaged, true);
    assert.equal(result.sha256, sha);
    assert.deepEqual(await readFile(path.join(root, 'api', 'bin', 'maple-model-compiler')), bytes);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('rejects a mismatched compiler checksum before packaging', async () => {
  const bytes = elfFixture();
  const root = await mkdtemp(path.join(os.tmpdir(), 'maple-compiler-package-'));
  try {
    await assert.rejects(packageMapleCompiler({
      root,
      platform: 'linux',
      arch: 'x64',
      env: {VERCEL: '1', MAPLE_UI_COSMETICS_REVISION: revision, MAPLE_MODEL_COMPILER_SHA256: '0'.repeat(64)},
      fetchImpl: async (url) => ({ok: true, status: 200, url: url.href, arrayBuffer: async () => bytes}),
      runVersionImpl: async () => ({sourceRevision: revision}),
    }), /checksum does not match/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
