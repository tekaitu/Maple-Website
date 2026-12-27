import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const websiteRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
};
const check = args.includes("--check");
const tokens = JSON.parse(await readFile(join(websiteRoot, "src/design/maple-design-tokens.json"), "utf8"));

const cssName = (name) => name.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
const colors = Object.entries(tokens.themes).flatMap(([theme, values]) =>
  Object.entries(values).map(([key, value]) => [`--maple-web-${theme}-${cssName(key)}`, value]),
);
const css = `/* Generated from maple-design-tokens.json. Run npm run tokens:generate. */\n:root {\n` +
  `  --maple-web-font-sans: ${tokens.typography.sans};\n` +
  `  --maple-web-font-display: ${tokens.typography.display};\n` +
  `  --maple-web-font-mono: ${tokens.typography.mono};\n` +
  Object.entries(tokens.spacing).map(([key, value]) => `  --maple-web-space-${key}: ${value}px;`).join("\n") + "\n" +
  Object.entries(tokens.radius).map(([key, value]) => `  --maple-web-radius-${cssName(key)}: ${value}px;`).join("\n") + "\n" +
  Object.entries(tokens.control).map(([key, value]) => `  --maple-web-control-${cssName(key)}: ${value}px;`).join("\n") + "\n" +
  `  --maple-web-motion-fast: ${tokens.motion.fastMs}ms;\n  --maple-web-motion-base: ${tokens.motion.baseMs}ms;\n  --maple-web-motion-ease: ${tokens.motion.easing};\n` +
  colors.map(([name, value]) => `  ${name}: ${value};`).join("\n") + "\n}\n";

function hexArgb(hex) {
  const clean = hex.slice(1);
  return clean.length === 6 ? `0xFF${clean.toUpperCase()}` : `0x${clean.toUpperCase()}`;
}

const javaFields = Object.entries(tokens.themes).flatMap(([theme, values]) => Object.entries(values)
  .filter(([key, value]) => key !== "border" && key !== "focus" && key !== "shadow" && value.startsWith("#"))
  .map(([key, value]) => `    public static final int ${theme.toUpperCase()}_${key.replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase()} = ${hexArgb(value)};`));
const java = `package dev.mapleclient.core.theme;\n\n/** Generated from Maple-Website/src/design/maple-design-tokens.json. Do not edit by hand. */\npublic final class MapleWebsiteTokens {\n    private MapleWebsiteTokens() { }\n${javaFields.join("\n")}\n    public static final int SPACE_1 = ${tokens.spacing["1"]};\n    public static final int SPACE_2 = ${tokens.spacing["2"]};\n    public static final int SPACE_3 = ${tokens.spacing["3"]};\n    public static final int SPACE_4 = ${tokens.spacing["4"]};\n    public static final int SPACE_5 = ${tokens.spacing["5"]};\n    public static final int CONTROL_RADIUS = ${tokens.radius.control};\n    public static final int CARD_RADIUS = ${tokens.radius.card};\n    public static final int PANEL_RADIUS = ${tokens.radius.panel};\n    public static final int CONTROL_HEIGHT = ${tokens.control.height};\n    public static final int FOCUS_WIDTH = ${tokens.control.focusWidth};\n    public static final int FOCUS_OFFSET = ${tokens.control.focusOffset};\n}\n`;
const rustFields = Object.entries(tokens.themes).flatMap(([theme, values]) => Object.entries(values)
  .filter(([key, value]) => key !== "border" && key !== "focus" && key !== "shadow" && value.startsWith("#"))
  .map(([key, value]) => `pub const ${theme.toUpperCase()}_${key.replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase()}: Color = Color(${hexArgb(value)});`));
const rust = `//! Generated from Maple-Website/src/design/maple-design-tokens.json. Do not edit by hand.\nuse crate::Color;\n\n${rustFields.join("\n")}\npub const SPACE: [f32; 6] = [${Object.values(tokens.spacing).map((value) => `${value}.0`).join(", ")}];\npub const CONTROL_RADIUS: f32 = ${tokens.radius.control}.0;\npub const CARD_RADIUS: f32 = ${tokens.radius.card}.0;\npub const PANEL_RADIUS: f32 = ${tokens.radius.panel}.0;\npub const CONTROL_HEIGHT: f32 = ${tokens.control.height}.0;\n`;

const outputs = [[join(websiteRoot, "src/design/maple-design-tokens.css"), css]];
const clientRoot = argValue("--client-dir");
const uiRoot = argValue("--ui-dir");
if (clientRoot) {
  outputs.push([join(resolve(clientRoot), "src/styles/maple-website-tokens.css"), css]);
  outputs.push([join(resolve(clientRoot), "fabric-mod/src/core/java/dev/mapleclient/core/theme/MapleWebsiteTokens.java"), java]);
}
if (uiRoot) outputs.push([join(resolve(uiRoot), "crates/maple-ui-core/src/website_tokens.rs"), rust]);

let stale = false;
for (const [path, content] of outputs) {
  if (check) {
    let existing = "";
    try { existing = await readFile(path, "utf8"); } catch { /* missing counts as stale */ }
    if (existing !== content) {
      console.error(`Stale generated tokens: ${path}`);
      stale = true;
    }
  } else {
    await writeFile(path, content, "utf8");
    console.log(`Generated ${path}`);
  }
}
if (stale) process.exitCode = 1;
