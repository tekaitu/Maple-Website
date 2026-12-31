import {execFile as execFileCallback} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';

const execFile = promisify(execFileCallback);
const MAX_ASSET_BYTES = 8 * 1024 * 1024;

export interface MapleCompiledModel {
  modelJson: Buffer;
  texturePng: Buffer;
  compilerVersion: number;
  sourceSha256: string;
  modelSha256: string;
  textureSha256: string;
}

/** Calls the Maple-UI compiler executable. The compiler is never allowed to come from request data. */
export async function compileBlockbenchWithMapleUi(
  source: Buffer,
  kind: string,
  compilerPath = process.env.VERCEL === '1'
    ? path.resolve(process.cwd(), 'api/bin/maple-model-compiler')
    : process.env.MAPLE_MODEL_COMPILER_PATH?.trim(),
): Promise<MapleCompiledModel> {
  if (!compilerPath) throw new Error('MAPLE_MODEL_COMPILER_PATH is not configured.');
  if (source.length < 1 || source.length > MAX_ASSET_BYTES) throw new Error('Blockbench source must be between 1 byte and 8 MB.');
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(kind)) throw new Error('Invalid compiler cosmetic kind.');

  const directory = await mkdtemp(path.join(os.tmpdir(), 'maple-model-compile-'));
  const input = path.join(directory, 'source.bbmodel');
  const outputModel = path.join(directory, 'model.maple-model-v1.json');
  const outputTexture = path.join(directory, 'texture.png');
  try {
    await writeFile(input, source, {flag: 'wx'});
    const {stdout} = await execFile(compilerPath, [input, outputModel, outputTexture, kind], {
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 16 * 1024,
    });
    const metadata = JSON.parse(stdout.trim()) as Record<string, unknown>;
    const modelJson = await readFile(outputModel);
    const texturePng = await readFile(outputTexture);
    const sourceSha256 = digest(source);
    const modelSha256 = digest(modelJson);
    const textureSha256 = digest(texturePng);
    if (
      metadata.compilerVersion !== 1 || metadata.sourceSha256 !== sourceSha256 ||
      metadata.modelSha256 !== modelSha256 || metadata.textureSha256 !== textureSha256 ||
      metadata.modelByteLength !== modelJson.length || metadata.textureByteLength !== texturePng.length ||
      modelJson.length > MAX_ASSET_BYTES || texturePng.length > MAX_ASSET_BYTES
    ) {
      throw new Error('Maple-UI compiler output integrity check failed.');
    }
    const model = JSON.parse(modelJson.toString('utf8')) as Record<string, unknown>;
    if (model.format !== 'maple-model-v1' || model.version !== 1 || model.sourceSha256 !== sourceSha256) {
      throw new Error('Maple-UI compiler returned an unsupported runtime model.');
    }
    if (!texturePng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw new Error('Maple-UI compiler returned an invalid PNG atlas.');
    }
    return {modelJson, texturePng, compilerVersion: 1, sourceSha256, modelSha256, textureSha256};
  } finally {
    const resolvedRoot = path.resolve(os.tmpdir());
    const resolvedDirectory = path.resolve(directory);
    if (path.dirname(resolvedDirectory) === resolvedRoot && path.basename(resolvedDirectory).startsWith('maple-model-compile-')) {
      await rm(resolvedDirectory, {recursive: true, force: true}).catch(() => {});
    }
  }
}

function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
