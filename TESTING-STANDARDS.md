# Maple testing standards

## Test the boundary that changed

Use the narrowest unit test first, then add integration or runtime coverage for observable boundaries, failure cases, concurrency, and regression behavior. Tests must assert behavior, not implementation trivia. Keep fixtures deterministic and synthetic. Never use production data or credentials.

## Existing verification lanes

| Repository | Local commands | What they establish |
| --- | --- | --- |
| Maple-Client | npm ci; npm run typecheck; npm test; npm run build; cargo fmt --manifest-path src-tauri/Cargo.toml --check; cargo check --manifest-path src-tauri/Cargo.toml; cargo test --manifest-path src-tauri/Cargo.toml; from fabric-mod run ./gradlew.bat test build | Frontend/native checks and mod compile/unit checks. |
| Maple-Client game | From fabric-mod run ./gradlew.bat runClientGameTest with the appropriate native runtime flags/path | A real Minecraft/Fabric integration test for the selected environment; only the tested versions/runtime are evidenced. |
| Maple-Website | bun install --frozen-lockfile; bun run lint; bun run test; bun run build; node scripts/build-vercel-api.mjs | TypeScript checks, unit/API/database tests, browser bundle and Vercel API bundle. PostgreSQL integration needs the test database environment documented by CI. |
| Maple-UI | cargo fmt --all --check; cargo clippy --workspace --all-targets --locked -- -D warnings; cargo test --workspace --locked; cargo build --workspace --release --locked | Rust workspace formatting, lint, tests and native/compiler build for the active host. |

Check current package scripts and workflow conditions when commands change. Do not silently substitute SQLite tests for a PostgreSQL-specific path or headless tests for an actual game/rendering boundary.

## Required coverage by change

- Identity/auth: valid, missing, expired, revoked, wrong-scope, CSRF/origin, and unauthorized principal cases.
- API and database: validation errors, dialect behavior, transaction rollback, idempotency, concurrency, and migration from realistic historical states where relevant.
- Assets/cosmetics: malformed package, unsupported capabilities, oversized/truncated data, hash mismatch, missing object, cache version changes, entitlement denial, and safe offline behavior.
- Native/launcher: command argument/path validation, storage failure, installer extraction and uninstall, runtime absent/invalid, and fallback behavior.
- UI: focus/keyboard/mouse, loading/error/empty/disabled states, scale/resize, clipping, and accessible naming where relevant.
- Performance: repeatable workload and before/after measurement; avoid timing-only assertions in unit tests.

## Evidence and reporting

Report exact commands and results, plus environment constraints. Separate local tests, CI checks, game/runtime tests, preview deployment, staging service verification, and production validation. A build does not prove the remote service, an installer on a clean machine, or every platform. Never claim a check passed unless its result was observed.
