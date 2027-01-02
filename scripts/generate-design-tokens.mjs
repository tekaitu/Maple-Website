import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const defaultWebsiteRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const MARKERS = {
  css: ["/* BEGIN MAPLE WEBSITE SHARED TOKENS */", "/* END MAPLE WEBSITE SHARED TOKENS */"],
  java: ["// BEGIN MAPLE WEBSITE SHARED TOKENS", "// END MAPLE WEBSITE SHARED TOKENS"],
  rust: ["// BEGIN MAPLE WEBSITE SHARED TOKENS", "// END MAPLE WEBSITE SHARED TOKENS"],
};

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function requireRecord(value, name) {
  if (!isRecord(value)) throw new Error(`Token source field "${name}" must be an object.`);
  return value;
}

function requirePositiveNumbers(value, name) {
  requireRecord(value, name);
  if (Object.keys(value).length === 0 || Object.entries(value).some(([, entry]) => typeof entry !== "number" || !Number.isFinite(entry) || entry <= 0)) {
    throw new Error(`Token source field "${name}" must contain positive finite numbers.`);
  }
}

export function validateTokenData(tokens) {
  requireRecord(tokens, "root");
  const typography = requireRecord(tokens.typography, "typography");
  for (const field of ["sans", "display", "mono"]) {
    if (typeof typography[field] !== "string" || typography[field].trim() === "") {
      throw new Error(`Token source field "typography.${field}" must be a non-empty string.`);
    }
  }
  requirePositiveNumbers(tokens.spacing, "spacing");
  requirePositiveNumbers(tokens.radius, "radius");
  requirePositiveNumbers(tokens.control, "control");
  const motion = requireRecord(tokens.motion, "motion");
  if (![motion.fastMs, motion.baseMs].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0) || typeof motion.easing !== "string" || motion.easing.trim() === "") {
    throw new Error('Token source field "motion" must have non-negative timing values and a non-empty easing string.');
  }
  const themes = requireRecord(tokens.themes, "themes");
  for (const theme of ["light", "dark"]) {
    const values = requireRecord(themes[theme], `themes.${theme}`);
    for (const [key, value] of Object.entries(values)) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`Token source field "themes.${theme}.${key}" must be a non-empty string.`);
      }
      if (value.startsWith("#") && !/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value)) {
        throw new Error(`Token source field "themes.${theme}.${key}" has an invalid hex color.`);
      }
    }
  }
  for (const key of ["1", "2", "3", "4", "5", "6"]) {
    if (tokens.spacing[key] === undefined) throw new Error(`Token source is missing spacing.${key}, required by generated outputs.`);
  }
  if (Object.keys(tokens.spacing).length !== 6) throw new Error("Token source spacing must contain exactly keys 1 through 6 for the current generated API.");
  for (const key of ["control", "card", "panel"]) {
    if (tokens.radius[key] === undefined) throw new Error(`Token source is missing radius.${key}, required by generated outputs.`);
  }
  for (const key of ["height", "focusWidth", "focusOffset"]) {
    if (tokens.control[key] === undefined) throw new Error(`Token source is missing control.${key}, required by generated outputs.`);
  }
  return tokens;
}

function hexArgb(hex) {
  const clean = hex.slice(1);
  return clean.length === 6 ? `0xFF${clean.toUpperCase()}` : `0x${clean.toUpperCase()}`;
}

function themeColorEntries(tokens) {
  return Object.entries(tokens.themes).flatMap(([theme, values]) =>
    Object.entries(values).map(([key, value]) => [`${theme.toUpperCase()}_${key.replace(/[A-Z]/g, (match) => `_${match}`).toUpperCase()}`, value]),
  );
}

export function renderSharedTokenBlocks(tokens) {
  validateTokenData(tokens);
  const cssName = (name) => name.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
  const css = [
    `  --maple-web-font-sans: ${tokens.typography.sans};`,
    `  --maple-web-font-display: ${tokens.typography.display};`,
    `  --maple-web-font-mono: ${tokens.typography.mono};`,
    ...Object.entries(tokens.spacing).map(([key, value]) => `  --maple-web-space-${key}: ${value}px;`),
    ...Object.entries(tokens.radius).map(([key, value]) => `  --maple-web-radius-${cssName(key)}: ${value}px;`),
    ...Object.entries(tokens.control).map(([key, value]) => `  --maple-web-control-${cssName(key)}: ${value}px;`),
    `  --maple-web-motion-fast: ${tokens.motion.fastMs}ms;`,
    `  --maple-web-motion-base: ${tokens.motion.baseMs}ms;`,
    `  --maple-web-motion-ease: ${tokens.motion.easing};`,
    ...themeColorEntries(tokens).map(([name, value]) => `  --maple-web-${name.replace(/_/g, "-").toLowerCase()}: ${value};`),
  ].join("\n");

  const java = [
    ...themeColorEntries(tokens)
      .filter(([name, value]) => !name.endsWith("_BORDER") && !name.endsWith("_FOCUS") && !name.endsWith("_SHADOW") && value.startsWith("#"))
      .map(([name, value]) => `    public static final int ${name} = ${hexArgb(value)};`),
    ...["1", "2", "3", "4", "5"].map((key) => `    public static final int SPACE_${key} = ${tokens.spacing[key]};`),
    `    public static final int CONTROL_RADIUS = ${tokens.radius.control};`,
    `    public static final int CARD_RADIUS = ${tokens.radius.card};`,
    `    public static final int PANEL_RADIUS = ${tokens.radius.panel};`,
    `    public static final int CONTROL_HEIGHT = ${tokens.control.height};`,
    `    public static final int FOCUS_WIDTH = ${tokens.control.focusWidth};`,
    `    public static final int FOCUS_OFFSET = ${tokens.control.focusOffset};`,
  ].join("\n");

  const rust = [
    ...themeColorEntries(tokens)
      .filter(([name, value]) => !name.endsWith("_BORDER") && !name.endsWith("_FOCUS") && !name.endsWith("_SHADOW") && value.startsWith("#"))
      .map(([name, value]) => `pub const ${name}: Color = Color(${hexArgb(value)});`),
    `pub const SPACE: [f32; 6] = [${Object.values(tokens.spacing).map((value) => `${value}.0`).join(", ")}];`,
    `pub const CONTROL_RADIUS: f32 = ${tokens.radius.control}.0;`,
    `pub const CARD_RADIUS: f32 = ${tokens.radius.card}.0;`,
    `pub const PANEL_RADIUS: f32 = ${tokens.radius.panel}.0;`,
    `pub const CONTROL_HEIGHT: f32 = ${tokens.control.height}.0;`,
  ].join("\n");

  return { css, java, rust };
}

export function mergeMarkedRegion(existing, startMarker, endMarker, generated, label = "token output") {
  const normalized = existing.replace(/\r\n/g, "\n");
  const start = normalized.indexOf(startMarker);
  const end = normalized.indexOf(endMarker);
  if (start < 0 || end < 0 || end <= start || normalized.indexOf(startMarker, start + startMarker.length) >= 0 || normalized.indexOf(endMarker, end + endMarker.length) >= 0) {
    throw new Error(`${label} must contain exactly one ordered pair of shared-token markers; refusing to replace repository-owned content.`);
  }
  const startLineEnd = normalized.indexOf("\n", start + startMarker.length);
  if (startLineEnd < 0 || startLineEnd > end) throw new Error(`${label} has malformed shared-token markers.`);
  return `${normalized.slice(0, startLineEnd + 1)}${generated}\n${normalized.slice(end)}`;
}

export async function generateTokens({ sourcePath, websiteRoot = defaultWebsiteRoot, clientRoot, uiRoot, check = false } = {}) {
  const resolvedWebsiteRoot = resolve(websiteRoot);
  const resolvedSource = resolve(sourcePath ?? join(resolvedWebsiteRoot, "src/design/maple-design-tokens.json"));
  let tokens;
  try {
    tokens = JSON.parse(await readFile(resolvedSource, "utf8"));
  } catch (error) {
    throw new Error(`Unable to read valid token JSON from ${resolvedSource}: ${error.message}`);
  }
  validateTokenData(tokens);
  const rendered = renderSharedTokenBlocks(tokens);
  const outputs = [[join(resolvedWebsiteRoot, "src/design/maple-design-tokens.css"), MARKERS.css, rendered.css]];
  if (clientRoot) {
    const root = resolve(clientRoot);
    outputs.push(
      [join(root, "src/styles/maple-website-tokens.css"), MARKERS.css, rendered.css],
      [join(root, "fabric-mod/src/core/java/dev/mapleclient/core/theme/MapleWebsiteTokens.java"), MARKERS.java, rendered.java],
    );
  }
  if (uiRoot) outputs.push([join(resolve(uiRoot), "crates/maple-ui-core/src/website_tokens.rs"), MARKERS.rust, rendered.rust]);

  const results = [];
  for (const [path, [startMarker, endMarker], content] of outputs) {
    let existing;
    try {
      existing = await readFile(path, "utf8");
    } catch (error) {
      throw new Error(`Cannot safely generate ${path}: target is missing or unreadable (${error.message}).`);
    }
    const updated = mergeMarkedRegion(existing, startMarker, endMarker, content, path);
    const stale = existing.replace(/\r\n/g, "\n") !== updated;
    results.push({ path, stale, updated });
  }

  if (!check) {
    for (const result of results) await writeFile(result.path, result.updated, "utf8");
  }
  return results.filter((result) => result.stale).map((result) => result.path);
}

function parseArgs(args) {
  const options = { check: false };
  const valueOptions = new Set(["--source", "--website-dir", "--client-dir", "--ui-dir"]);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--check") {
      options.check = true;
      continue;
    }
    if (!valueOptions.has(arg) || !args[index + 1] || args[index + 1].startsWith("--")) throw new Error(`Unknown or incomplete argument: ${arg}`);
    const key = { "--source": "sourcePath", "--website-dir": "websiteRoot", "--client-dir": "clientRoot", "--ui-dir": "uiRoot" }[arg];
    options[key] = args[index + 1];
    index += 1;
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const stale = await generateTokens(options);
  if (options.check) {
    if (stale.length) {
      for (const path of stale) console.error(`Stale shared token block: ${path}`);
      process.exitCode = 1;
    } else {
      console.log("Shared token blocks are current.");
    }
  } else {
    console.log("Shared token blocks generated; platform extension regions were preserved.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
