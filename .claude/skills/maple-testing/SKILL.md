---
name: maple-testing
description: Use when adding, selecting, diagnosing, or reporting tests across Maple Website, Client, Fabric mod, or Maple-UI.
---

# Maple testing

## Scope and responsibilities
Choose tests that prove the affected contract and failure behavior. Report only observed results.

## Maple context
Website has Bun/Node TypeScript and SQLite/PostgreSQL integration tests. Client has Vitest, Rust tests, Gradle tests, installer checks, and Minecraft GameTests. Maple-UI has Rust unit/integration tests, cross-platform CI, and a UI hot-path benchmark.

## Required inspection
Read TESTING-STANDARDS.md and package/workspace manifests. Inspect nearby tests and the CI workflow, including conditions, environment variables, services, and test JVM flags. Identify whether a test is headless, uses mocks, starts Minecraft, or reaches staging services.

## Workflow
Map each changed behavior to a unit, integration, runtime, or contract test. Cover success and meaningful failure cases, concurrency/idempotency where state can race, and regression behavior. Use isolated fixtures and ephemeral DBs. Run narrow checks first and relevant CI commands next. Never invoke production migrations or use production accounts/data.

## Quality and verification
A passing unit test proves only its tested boundary. Distinguish tests from lint/typecheck/build, and local from CI. Include exact command, exit/result, database dialect, runtime/platform, and skipped tests.

## Common failure patterns
Calling a mocked HTTP path end-to-end; using one database dialect to claim another; not forwarding JVM flags; treating a successful compile as behavior proof; claiming tests were run based on workflow configuration.

## Required report
Changed behavior, test cases added/used, exact commands and results, skips/failures, environment limits, and remaining unverified paths.

## References
TESTING-STANDARDS.md, RELEASE-PROCESS.md, the relevant CI workflow.
