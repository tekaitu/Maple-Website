import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkParity, SHARED_ROOT_FILES, SKILL_NAMES, syncClaudeSkills, validateReleaseWorkflowPermissions } from "../scripts/maple-toolkit.mjs";

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), "maple-toolkit-parity-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const dirs = {
    client: join(base, "Maple-Client"),
    website: join(base, "Maple-Website"),
    ui: join(base, "Maple-UI"),
  };
  for (const root of Object.values(dirs)) {
    for (const file of SHARED_ROOT_FILES) {
      const path = join(root, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `shared ${file}\n`);
    }
    for (const name of SKILL_NAMES) {
      const path = join(root, ".agents", "skills", name, "SKILL.md");
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `---\nname: ${name}\ndescription: fixture\n---\n${name}\n`);
    }
  }
  const workflow = join(dirs.ui, ".github/workflows/maple-model-compiler-release.yml");
  await mkdir(dirname(workflow), { recursive: true });
  await writeFile(workflow, "permissions:\n  contents: read\njobs:\n  linux-x64:\n    runs-on: ubuntu-latest\n  windows-x64:\n    runs-on: windows-latest\n  publish:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n    steps:\n      - run: gh release create\n");
  return dirs;
}

test("Claude skill sync creates all nine mirrors and parity check passes", async (t) => {
  const dirs = await fixture(t);
  await syncClaudeSkills(dirs);
  assert.deepEqual(await checkParity(dirs), []);
  for (const root of Object.values(dirs)) {
    for (const name of SKILL_NAMES) {
      const canonical = await readFile(join(root, ".agents", "skills", name, "SKILL.md"), "utf8");
      const claude = await readFile(join(root, ".claude", "skills", name, "SKILL.md"), "utf8");
      assert.equal(claude, canonical);
    }
  }
});

test("parity check reports missing and changed shared files and Claude mirrors", async (t) => {
  const dirs = await fixture(t);
  await syncClaudeSkills(dirs);
  await writeFile(join(dirs.client, "TESTING-STANDARDS.md"), "different\n");
  await writeFile(join(dirs.client, ".claude/skills/maple-security/SKILL.md"), "stale mirror\n");
  await rm(join(dirs.ui, "SECURITY-STANDARDS.md"));
  await rm(join(dirs.ui, ".claude/skills/maple-release/SKILL.md"));
  const issues = await checkParity(dirs);
  assert.ok(issues.some((issue) => issue.includes("Shared file differs: Maple-Client/TESTING-STANDARDS.md")));
  assert.ok(issues.some((issue) => issue.includes("Missing or unreadable file: Maple-UI/SECURITY-STANDARDS.md")));
  assert.ok(issues.some((issue) => issue.includes("Claude skill mirror is stale: Maple-Client/.claude/skills/maple-security/SKILL.md")));
  assert.ok(issues.some((issue) => issue.includes("Missing or unreadable file: Maple-UI/.claude/skills/maple-release/SKILL.md")));
});

test("parity check treats line-ending changes as byte differences", async (t) => {
  const dirs = await fixture(t);
  await syncClaudeSkills(dirs);
  const agentsPath = join(dirs.client, "AGENTS.md");
  await writeFile(agentsPath, (await readFile(agentsPath, "utf8")).replaceAll("\n", "\r\n"));
  const issues = await checkParity(dirs);
  assert.ok(issues.some((issue) => issue.includes("Shared file differs: Maple-Client/AGENTS.md")));
});

test("skill sync refuses divergent canonical skill sources before writing mirrors", async (t) => {
  const dirs = await fixture(t);
  await writeFile(join(dirs.ui, ".agents/skills/maple-architecture/SKILL.md"), "divergent source\n");
  await assert.rejects(syncClaudeSkills(dirs), /Canonical skill differs across repositories/);
  await assert.rejects(readFile(join(dirs.client, ".claude/skills/maple-architecture/SKILL.md"), "utf8"), { code: "ENOENT" });
});

test("static release permission check keeps write access only in the publish job", async () => {
  const valid = "permissions:\n  contents: read\njobs:\n  linux-x64:\n    runs-on: ubuntu-latest\n  publish:\n    permissions:\n      contents: write\n";
  assert.deepEqual(validateReleaseWorkflowPermissions(valid), []);
  assert.ok(validateReleaseWorkflowPermissions(valid.replace("  contents: read", "  contents: write")).some((issue) => issue.includes("workflow-level permissions")));
  assert.ok(validateReleaseWorkflowPermissions(valid.replace("  publish:\n    permissions:\n      contents: write\n", "  publish:\n    runs-on: ubuntu-latest\n")).some((issue) => issue.includes("Only the Maple-UI publish job")));
});
