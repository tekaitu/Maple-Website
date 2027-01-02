---
name: maple-release
description: Use when preparing, qualifying, or reviewing a Maple commit, PR checks, launcher/mod/compiler artifacts, preview, staging, or release evidence.
---

# Maple release

## Scope and responsibilities
Build an evidence chain from exact source SHA to the artifact/environment actually checked. Do not merge or deploy unless separately authorized.

## Maple context
Client Windows CI packages launcher/installer and Fabric artifacts and runs selected GameTests. Website CI builds the API/site and uses PostgreSQL tests plus a pinned Maple-UI compiler. Maple-UI builds native artifacts on Windows/Linux/macOS and has immutable compiler release handling.

## Required inspection
Read RELEASE-PROCESS.md and the current workflow YAML. Inspect branch/commit, workflow conditions, permissions, dependency pins, artifacts, checksums, target OS/architecture, runtime versions, and deployment environment.

## Workflow
Confirm scope and allowed actions. Run relevant checks. Inspect actual workflow result at the exact SHA. Verify artifact contents and checksum, package identity, clean-install behavior, and runtime dependency as applicable. Keep preview and staging isolated. Record blockers instead of filling gaps with assumptions.

## Quality and verification
Separate implemented, local, CI, preview, staging, and production evidence. Confirm no production migration/data change or secret exposure. A successful build is not a full release qualification.

## Common failure patterns
Reading a green workflow file as a green run; citing the wrong PR SHA; mixing Preview/Production; treating build artifacts as installed-player evidence; claiming staging without real service/account tests.

## Required report
Repo and exact SHA, checks and run links/names, artifact and target, verification level, failures/skips, blockers, and any action taken. Never imply a merge/deploy occurred when it did not.

## References
RELEASE-PROCESS.md, TESTING-STANDARDS.md, current .github/workflows files.
