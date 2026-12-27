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
const constantName = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toUpperCase();
const slotNames = ["compact", "standard", "large"];

function flatten(value, path = []) {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => flatten(entry, [...path, slotNames[index] ?? String(index + 1)]));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) => flatten(entry, [...path, key]));
  }
  return [[path, value]];
}

const cssLines = [
  "/* Generated from maple-design-tokens.json. Run the token generator. */",
  ":root {",
  `  --maple-web-font-sans: ${tokens.typography.sans};`,
  `  --maple-web-font-display: ${tokens.typography.display};`,
  `  --maple-web-font-mono: ${tokens.typography.mono};`,
  `  --maple-web-motion-fast: ${tokens.motion.fastMs}ms;`,
  `  --maple-web-motion-base: ${tokens.motion.baseMs}ms;`,
  `  --maple-web-motion-ease: ${tokens.motion.easing};`,
];
for (const [theme, values] of Object.entries(tokens.themes)) {
  for (const [key, value] of Object.entries(values)) {
    if (key === "borderArgb") continue;
    cssLines.push(`  --maple-web-${theme}-${cssName(key)}: ${value};`);
  }
}
for (const [platform, values] of Object.entries(tokens.platforms)) {
  for (const [path, value] of flatten(values)) {
    if (typeof value === "string" || typeof value === "number") {
      const unit = typeof value === "number" && path.at(-1) !== "shadowAlpha" ? "px" : "";
      cssLines.push(`  --maple-web-${platform}-${path.map(cssName).join("-")}: ${value}${unit};`);
    }
  }
}
const css = `${cssLines.join("\n")}\n}\n`;

function hexArgb(hex) {
  const clean = hex.slice(1);
  return clean.length === 6 ? `0xFF${clean.toUpperCase()}` : `0x${clean.toUpperCase()}`;
}

const javaFields = Object.entries(tokens.themes).flatMap(([theme, values]) => Object.entries(values)
  .filter(([key, value]) => key !== "border" && key !== "focus" && typeof value === "string" && value.startsWith("#"))
  .map(([key, value]) => `    public static final int ${constantName(`${theme}_${key}`)} = ${hexArgb(value)};`));
const javaPlatformFields = Object.entries(tokens.platforms).flatMap(([platform, values]) => flatten(values)
  .filter(([, value]) => typeof value === "number")
  .map(([path, value]) => `    public static final ${Number.isInteger(value) ? "int" : "float"} ${constantName(`${platform}_${path.join("_")}`)} = ${value}${Number.isInteger(value) ? "" : "f"};`));
const java = `package dev.mapleclient.core.theme;\n\n/** Generated from Maple-Website/src/design/maple-design-tokens.json. Do not edit by hand. */\npublic final class MapleWebsiteTokens {\n    private MapleWebsiteTokens() { }\n${[...javaFields, ...javaPlatformFields].join("\n")}\n}\n`;

const rustFields = Object.entries(tokens.themes).flatMap(([theme, values]) => Object.entries(values)
  .filter(([key, value]) => key !== "border" && key !== "focus" && typeof value === "string" && value.startsWith("#"))
  .map(([key, value]) => `pub const ${constantName(`${theme}_${key}`)}: Color = Color(${hexArgb(value)});`));
const rustPlatformFields = Object.entries(tokens.platforms).flatMap(([platform, values]) => flatten(values)
  .filter(([, value]) => typeof value === "number")
  .map(([path, value]) => `pub const ${constantName(`${platform}_${path.join("_")}`)}: f32 = ${Number.isInteger(value) ? `${value}.0` : value};`));
const rust = `//! Generated from Maple-Website/src/design/maple-design-tokens.json. Do not edit by hand.\nuse crate::Color;\n\n${[...rustFields, ...rustPlatformFields].join("\n")}\n`;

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
