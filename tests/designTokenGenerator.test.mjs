import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { generateTokens } from "../scripts/generate-design-tokens.mjs";

const cssMarkers = "/* BEGIN MAPLE WEBSITE SHARED TOKENS */\nold shared css\n/* END MAPLE WEBSITE SHARED TOKENS */";
const javaMarkers = "// BEGIN MAPLE WEBSITE SHARED TOKENS\nold shared java\n// END MAPLE WEBSITE SHARED TOKENS";
const rustMarkers = "// BEGIN MAPLE WEBSITE SHARED TOKENS\nold shared rust\n// END MAPLE WEBSITE SHARED TOKENS";
const sourceTemplate = new URL("../src/design/maple-design-tokens.json", import.meta.url);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "maple-token-generator-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const websiteRoot = join(root, "Maple-Website");
  const clientRoot = join(root, "Maple-Client");
  const uiRoot = join(root, "Maple-UI");
  const sourcePath = join(websiteRoot, "src/design/maple-design-tokens.json");
  const clientCss = join(clientRoot, "src/styles/maple-website-tokens.css");
  const java = join(clientRoot, "fabric-mod/src/core/java/dev/mapleclient/core/theme/MapleWebsiteTokens.java");
  const rust = join(uiRoot, "crates/maple-ui-core/src/website_tokens.rs");
  const files = [sourcePath, join(websiteRoot, "src/design/maple-design-tokens.css"), clientCss, java, rust];
  for (const path of files) await mkdir(dirname(path), { recursive: true });
  await writeFile(sourcePath, await readFile(sourceTemplate, "utf8"));
  await writeFile(files[1], `:root {\n${cssMarkers}\n}\n`);
  await writeFile(clientCss, `:root {\n${cssMarkers}\n  --maple-web-minecraft-extension: 19px;\n}\n`);
  await writeFile(java, `package fixture;\nclass MapleWebsiteTokens {\n${javaMarkers}\n    public static final int MINECRAFT_SPACING_1 = 2;\n}\n`);
  await writeFile(rust, `use crate::Color;\n${rustMarkers}\npub const MINECRAFT_SPACING_1: f32 = 2.0;\n`);
  return { websiteRoot, clientRoot, uiRoot, sourcePath, files, clientCss, java, rust };
}

async function generate(f) {
  return generateTokens({
    sourcePath: f.sourcePath,
    websiteRoot: f.websiteRoot,
    clientRoot: f.clientRoot,
    uiRoot: f.uiRoot,
  });
}

test("generates shared tokens deterministically and preserves platform extension regions", async (t) => {
  const f = await fixture(t);
  await generate(f);
  const first = await Promise.all(f.files.slice(1).map((path) => readFile(path, "utf8")));
  assert.match(first[0], /--maple-web-space-6: 32px;/);
  assert.match(first[1], /--maple-web-minecraft-extension: 19px;/);
  assert.match(first[2], /MINECRAFT_SPACING_1 = 2;/);
  assert.match(first[3], /MINECRAFT_SPACING_1: f32 = 2\.0;/);
  assert.equal((await generate(f)).length, 0);
  const second = await Promise.all(f.files.slice(1).map((path) => readFile(path, "utf8")));
  assert.deepEqual(second, first);
});

test("check normalizes Windows line endings and reports stale shared blocks without writing", async (t) => {
  const f = await fixture(t);
  await generate(f);
  for (const path of f.files.slice(1)) {
    const content = await readFile(path, "utf8");
    await writeFile(path, content.replace(/\n/g, "\r\n"));
  }
  assert.deepEqual(await generateTokens({ ...f, check: true }), []);
  const css = await readFile(f.clientCss, "utf8");
  await writeFile(f.clientCss, css.replace("--maple-web-space-1: 4px;", "--maple-web-space-1: 99px;"));
  const beforeCheck = await readFile(f.clientCss, "utf8");
  const stale = await generateTokens({ ...f, check: true });
  assert.deepEqual(stale, [f.clientCss]);
  assert.equal(await readFile(f.clientCss, "utf8"), beforeCheck);
});

test("rejects missing, malformed JSON, and incomplete token source data", async (t) => {
  const f = await fixture(t);
  await assert.rejects(generateTokens({ ...f, sourcePath: join(f.websiteRoot, "missing.json") }), /Unable to read valid token JSON/);
  await writeFile(f.sourcePath, "{not json");
  await assert.rejects(generate(f), /Unable to read valid token JSON/);
  await writeFile(f.sourcePath, JSON.stringify({ typography: { sans: "x", display: "x", mono: "x" } }));
  await assert.rejects(generate(f), /Token source field "spacing" must be an object/);
});
