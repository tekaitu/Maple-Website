# Maple engineering instructions

Read this file before changing code. Source and workflows define current behavior; verify documents against them.

- Understand repository and cross-repository ownership before editing. Use the relevant workflow in .agents/skills/maple-*/SKILL.md.
- Preserve boundaries: Website owns identity, authorization, data and API decisions; Client owns desktop and Minecraft host integration; Maple-UI owns host-neutral UI, contracts and package parsing.
- Keep changes focused and backward-compatible. Reuse existing abstractions, tokens, tests and CI. Do not add product features, dependencies, architecture rewrites, or unrelated changes unless requested. Never trust client-side validation for security.
- Enforce authorization server-side, keep credentials out of source/logs, validate untrusted inputs, and test failure and regression cases.
- Preserve Maple branding and platform-specific UI constraints. Do not claim test, deployment, staging, or production results without direct evidence.
- Do not deploy, merge, run production migrations, or modify production data unless the task explicitly authorizes it.
- Before finishing, review the diff and report exact files, checks/results, and unresolved limitations.

Detailed standards: ARCHITECTURE.md, SECURITY-STANDARDS.md, DESIGN-SYSTEM.md, API-CONTRACTS.md, TESTING-STANDARDS.md, PERFORMANCE-STANDARDS.md, RELEASE-PROCESS.md, and ENGINEERING-WORKFLOW.md.
