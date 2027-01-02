# Maple engineering workflow

## Work sequence

1. Restate the requested outcome and exclusions. Identify the repository or repositories from actual call paths.
2. Read the root instructions, the relevant Maple skill, current source, adjacent tests, and CI workflow. Treat docs as claims to verify.
3. Map owner, caller, data/control flow, API or ABI contract, failure states, and compatibility consumers.
4. Choose the smallest focused change. Prefer an existing service, component, token, test harness, build job, or validation boundary.
5. Add/update tests at the owner boundary and failure cases. Update contracts and docs with the same change.
6. Run only relevant checks plus required cross-repository checks. Review the final diff and ensure generated output is understood.
7. Report files, behavior, exact verification, limitations, and unresolved decisions. Keep implementation, verification, deployment, and production claims separate.

## Cross-repository routing

- Identity, API authorization, account and entitlement semantics, database, R2 publication: Maple-Website owns the server decision.
- Desktop shell, Windows installer, Microsoft device flow, native launcher commands: Maple-Client.
- Minecraft lifecycle, input, game rendering, mod version adapters and GameTests: Maple-Client fabric-mod.
- Host-neutral widgets, layout, painter/wire contracts, cosmetic package parser/compiler, optional JNI/C ABI: Maple-UI.
- Shared HTTP/package changes require all Website and Client consumers inspected. Shared visual-token changes require Website source and Client/Maple-UI generated/platform values inspected.

## Change discipline

Keep a task focused and reviewable. Do not rewrite architecture, add dependencies, or modify unrelated behavior to compensate for unclear ownership. Preserve backward compatibility unless the task explicitly approves a migration. Do not weaken security, validation, tests, branding, or CI to get a green result. Do not deploy, merge, run production migrations, or modify production data without explicit authorization.

Keep AGENTS.md, CLAUDE.md, the seven shared standards after ARCHITECTURE.md, and all nine Maple skills byte-identical across the three repositories. Each root ARCHITECTURE.md is intentionally repository-specific. Verify file hashes after changing shared guidance.

Claude skill files under `.claude/skills` are generated mirrors; edit canonical skill content under `.agents/skills`. From the Maple-Website root, run `bun run toolkit:skills:sync -- --client-dir ../Maple-Client --ui-dir ../Maple-UI`, then `bun run toolkit:parity -- --client-dir ../Maple-Client --ui-dir ../Maple-UI`. If the repositories are not sibling directories, pass `--client-dir`, `--website-dir`, and `--ui-dir` with paths relative to the command's working directory. The parity check compares shared files and skill mirrors byte-for-byte, reports missing or differing files and invalid Maple-UI release-workflow permission scope, and does not write files in check mode. Website CI runs the same check before its build and test job, using matching public sibling branches when available and the PR base branch or `main` otherwise.

## Required report

Provide: outcome; changed files by repository; architecture/contracts touched; tests and exact results; CI/preview/staging evidence if observed; known limitations; unresolved decisions; commit/PR details only if actually created. List failed or skipped checks plainly.
