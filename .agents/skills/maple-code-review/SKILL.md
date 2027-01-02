---
name: maple-code-review
description: Use for a Maple pull request or diff review focused on correctness, security, architecture, compatibility, tests, design, and release risk.
---

# Maple code review

## Scope and responsibilities
Review the proposed diff for actionable defects. Do not edit files during a review unless the user asks for a fix.

## Maple context
Check Website authorization and dialect-aware DB behavior; Client Tauri/native and Minecraft thread/version boundaries; Maple-UI host-neutral, FFI, parser, and ABI contracts; cross-repo API/package/token consumers.

## Required inspection
Read AGENTS.md and relevant standards. Inspect the full diff with surrounding source, route/middleware or adapter call paths, tests, and changed workflow. Compare claims with code. Check exact target branch and commit where available.

## Workflow
Look for regressions, data loss, auth bypass, unsafe parsing, concurrency/race behavior, incorrect fallback, protocol drift, UI state/accessibility regressions, missing coverage, and release artifact mistakes. Reproduce only with safe local/isolated commands. Rank findings by severity and confidence.

## Quality and verification
Lead with findings, sorted by severity. Each finding names exact file and line, concrete condition, user/data impact, and why current tests miss it. Do not report style preferences as defects. State when no actionable findings exist and identify areas not validated.

## Common failure patterns
Repeating generic status, flagging intentional platform differences, trusting documentation over code, describing speculative risks as bugs, or asserting a test failed without a run result.

## Required report
Findings; verification and exact commands; remaining uncertainty. Keep the review concise and evidence-based.

## References
SECURITY-STANDARDS.md, API-CONTRACTS.md, TESTING-STANDARDS.md, ARCHITECTURE.md.
