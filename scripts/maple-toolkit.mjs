import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const websiteRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const SKILL_NAMES = [
  "maple-architecture",
  "maple-security",
  "maple-security-audit",
  "maple-testing",
  "maple-ui-ux",
  "maple-integration",
  "maple-performance",
  "maple-release",
  "maple-code-review",
];
export const SHARED_ROOT_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "SECURITY-STANDARDS.md",
  "DESIGN-SYSTEM.md",
  "API-CONTRACTS.md",
  "TESTING-STANDARDS.md",
  "PERFORMANCE-STANDARDS.md",
  "RELEASE-PROCESS.md",
  "ENGINEERING-WORKFLOW.md",
];

const normalizeText = (value) => value.replace(/\r\n/g, "\n");

export function resolveRepoDirs({ clientDir, websiteDir, uiDir } = {}) {
  const resolvedWebsite = resolve(websiteDir ?? websiteRoot);
  return {
    client: resolve(clientDir ?? join(resolvedWebsite, "..", "Maple-Client")),
    website: resolvedWebsite,
    ui: resolve(uiDir ?? join(resolvedWebsite, "..", "Maple-UI")),
  };
}

function relativeLabel(repoName, relativePath) {
  return `${repoName}/${relativePath.replace(/\\/g, "/")}`;
}

async function readRequired(path, label, issues) {
  try {
    return await readFile(path, "utf8");
  } catch {
    issues.push(`Missing or unreadable file: ${label}`);
    return null;
  }
}

export async function checkParity(repoDirs) {
  const roots = [
    ["Maple-Website", resolve(repoDirs.website)],
    ["Maple-Client", resolve(repoDirs.client)],
    ["Maple-UI", resolve(repoDirs.ui)],
  ];
  const issues = [];
  const sharedPaths = [
    ...SHARED_ROOT_FILES,
    ...SKILL_NAMES.map((name) => `.agents/skills/${name}/SKILL.md`),
  ];

  for (const relativePath of sharedPaths) {
    const contents = [];
    for (const [repoName, root] of roots) {
      const content = await readRequired(join(root, relativePath), relativeLabel(repoName, relativePath), issues);
      if (content !== null) contents.push([repoName, content]);
    }
    if (contents.length === roots.length && contents.some(([, content]) => content !== contents[0][1])) {
      for (const [repoName, content] of contents.slice(1)) {
        if (content !== contents[0][1]) issues.push(`Shared file differs: ${relativeLabel(repoName, relativePath)} does not match ${relativeLabel(contents[0][0], relativePath)}`);
      }
    }
  }

  for (const [repoName, root] of roots) {
    for (const name of SKILL_NAMES) {
      const canonicalPath = `.agents/skills/${name}/SKILL.md`;
      const claudePath = `.claude/skills/${name}/SKILL.md`;
      const canonical = await readRequired(join(root, canonicalPath), relativeLabel(repoName, canonicalPath), issues);
      const claude = await readRequired(join(root, claudePath), relativeLabel(repoName, claudePath), issues);
      if (canonical !== null && claude !== null && canonical !== claude) {
        issues.push(`Claude skill mirror is stale: ${relativeLabel(repoName, claudePath)} differs from ${relativeLabel(repoName, canonicalPath)}; run the skill sync command.`);
      }
    }
  }

  const uiRoot = resolve(repoDirs.ui);
  const workflowPath = ".github/workflows/maple-model-compiler-release.yml";
  const workflow = await readRequired(join(uiRoot, workflowPath), relativeLabel("Maple-UI", workflowPath), issues);
  if (workflow !== null) issues.push(...validateReleaseWorkflowPermissions(workflow));

  return issues;
}

export function validateReleaseWorkflowPermissions(workflow) {
  const lines = normalizeText(workflow).split("\n");
  const issues = [];
  const topPermissions = lines.findIndex((line) => line === "permissions:");
  const publishStart = lines.findIndex((line) => line === "  publish:");
  if (topPermissions < 0) {
    issues.push("Maple-UI release workflow must declare workflow-level read-only permissions.");
  } else {
    const topEnd = lines.findIndex((line, index) => index > topPermissions && line && !line.startsWith(" "));
    const block = lines.slice(topPermissions + 1, topEnd < 0 ? lines.length : topEnd).filter((line) => line.trim().length > 0);
    if (block.length !== 1 || block[0] !== "  contents: read") {
      issues.push("Maple-UI release workflow must keep workflow-level permissions to `contents: read`.");
    }
  }
  if (publishStart < 0) {
    issues.push("Maple-UI release workflow is missing the publish job that owns release creation.");
  }
  const writeLines = lines.flatMap((line, index) => line.trim() === "contents: write" ? [index] : []);
  const publishEnd = publishStart < 0 ? -1 : lines.findIndex((line, index) => index > publishStart && /^  [A-Za-z0-9_-]+:$/.test(line));
  const publishBlock = publishStart < 0 ? [] : lines.slice(publishStart, publishEnd < 0 ? lines.length : publishEnd);
  const hasPublishWrite = publishBlock.some((line, index) => line === "      contents: write" && publishBlock[index - 1] === "    permissions:");
  if (!hasPublishWrite || writeLines.length !== 1 || writeLines[0] < publishStart || (publishEnd >= 0 && writeLines[0] >= publishEnd)) {
    issues.push("Only the Maple-UI publish job may receive `contents: write`, and it must declare that permission at job scope.");
  }
  return issues;
}

export async function syncClaudeSkills(repoDirs) {
  const roots = [
    ["Maple-Website", resolve(repoDirs.website)],
    ["Maple-Client", resolve(repoDirs.client)],
    ["Maple-UI", resolve(repoDirs.ui)],
  ];
  const issues = [];
  const canonical = new Map();
  for (const name of SKILL_NAMES) {
    const relativePath = `.agents/skills/${name}/SKILL.md`;
    const copies = [];
    for (const [repoName, root] of roots) {
      const content = await readRequired(join(root, relativePath), relativeLabel(repoName, relativePath), issues);
      if (content !== null) copies.push([repoName, content]);
    }
    if (copies.length === roots.length && copies.some(([, content]) => content !== copies[0][1])) {
      issues.push(`Canonical skill differs across repositories: ${relativePath}; reconcile .agents copies before syncing Claude skills.`);
    }
    if (copies.length === roots.length) canonical.set(name, copies[0][1]);
  }
  if (issues.length) throw new Error(`Claude skill synchronization stopped before writing files:\n${issues.join("\n")}`);

  for (const [, root] of roots) {
    for (const name of SKILL_NAMES) {
      const target = join(root, ".claude", "skills", name, "SKILL.md");
      await mkdir(join(root, ".claude", "skills", name), { recursive: true });
      await writeFile(target, canonical.get(name), "utf8");
    }
  }
}

function parseArgs(args) {
  const [command, ...rest] = args;
  if (!new Set(["check", "sync-claude-skills"]).has(command)) throw new Error("Usage: maple-toolkit.mjs <check|sync-claude-skills> [--client-dir PATH] [--website-dir PATH] [--ui-dir PATH]");
  const options = {};
  const values = new Map([["--client-dir", "clientDir"], ["--website-dir", "websiteDir"], ["--ui-dir", "uiDir"]]);
  for (let index = 0; index < rest.length; index += 1) {
    const key = values.get(rest[index]);
    if (!key || !rest[index + 1] || rest[index + 1].startsWith("--")) throw new Error(`Unknown or incomplete argument: ${rest[index]}`);
    options[key] = rest[index + 1];
    index += 1;
  }
  return { command, repoDirs: resolveRepoDirs(options) };
}

async function main() {
  const { command, repoDirs } = parseArgs(process.argv.slice(2));
  if (command === "sync-claude-skills") {
    await syncClaudeSkills(repoDirs);
    console.log("Synchronized all nine Claude skill mirrors from matching .agents sources in all three repositories.");
    return;
  }
  const issues = await checkParity(repoDirs);
  if (issues.length) {
    for (const issue of issues) console.error(issue);
    process.exitCode = 1;
    return;
  }
  console.log("Shared toolkit files and all Claude skill mirrors match across Maple-Client, Maple-Website, and Maple-UI.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
