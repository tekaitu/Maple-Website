import {createHash} from 'node:crypto';
import {chmod, mkdir, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_COMPILER_BYTES = 100 * 1024 * 1024;

export function isLinuxX64Elf(bytes) {
  return bytes.length >= 64 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46 &&
    bytes[4] === 2 && bytes[5] === 1 && bytes.readUInt16LE(18) === 62;
}

function runVersion(binaryPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, ['--version', '--json'], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    const timeout = setTimeout(() => child.kill('SIGKILL'), 5_000);
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(`Compiler version check exited ${code}: ${stderr.slice(0, 2000)}`));
      try { resolve(JSON.parse(stdout.trim())); }
      catch { reject(new Error('Maple-UI compiler --version did not return JSON.')); }
    });
  });
}

export async function packageMapleCompiler({
  fetchImpl = fetch,
  runVersionImpl = runVersion,
  env = process.env,
  root = ROOT,
  platform = process.platform,
  arch = process.arch,
} = {}) {
  if (env.VERCEL !== '1') return {packaged: false, reason: 'not a Vercel build'};
  if (platform !== 'linux' || arch !== 'x64') {
    throw new Error(`Maple-UI compiler packaging requires Linux x64; got ${platform}/${arch}.`);
  }
  const revision = env.MAPLE_UI_COSMETICS_REVISION ?? '';
  const expectedSha256 = env.MAPLE_MODEL_COMPILER_SHA256 ?? '';
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('MAPLE_UI_COSMETICS_REVISION must be an immutable 40 character Maple-UI commit SHA.');
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) throw new Error('MAPLE_MODEL_COMPILER_SHA256 must pin the release asset bytes.');

  const url = new URL(`https://github.com/tekaitu/Maple-UI/releases/download/maple-ui-cosmetics-${revision}/maple-model-compiler-linux-x64`);
  const response = await fetchImpl(url, {redirect: 'follow', signal: AbortSignal.timeout(20_000)});
  if (!response.ok) throw new Error(`Pinned Maple-UI compiler download failed with HTTP ${response.status}.`);
  const finalHost = new URL(response.url || url).hostname;
  if (!['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(finalHost)) {
    throw new Error('Pinned Maple-UI compiler download redirected to an untrusted host.');
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1 || bytes.length > MAX_COMPILER_BYTES || !isLinuxX64Elf(bytes)) {
    throw new Error('Pinned Maple-UI compiler is not a bounded Linux x64 ELF executable.');
  }
  const actualSha256 = createHash('sha256').update(bytes).digest('hex');
  if (actualSha256 !== expectedSha256) throw new Error('Pinned Maple-UI compiler checksum does not match.');

  const binDir = path.join(root, 'api', 'bin');
  const binaryPath = path.join(binDir, 'maple-model-compiler');
  await mkdir(binDir, {recursive: true});
  await writeFile(binaryPath, bytes, {mode: 0o755});
  await chmod(binaryPath, 0o755);
  const metadata = await runVersionImpl(binaryPath);
  if (metadata.sourceRevision !== revision || metadata.compilerVersion !== 1 ||
      metadata.runtimeModelFormat !== 'maple-model-v1' || metadata.runtimeModelVersion !== 1) {
    throw new Error('Pinned Maple-UI compiler metadata does not match the selected immutable revision and runtime contract.');
  }
  return {packaged: true, revision, sha256: actualSha256, bytes: bytes.length, binaryPath};
}

if (process.env.VERCEL === '1') {
  const result = await packageMapleCompiler();
  process.stdout.write(`Packaged Maple-UI compiler ${result.revision} (${result.sha256}, ${result.bytes} bytes).\n`);
}
