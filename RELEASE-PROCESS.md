# Maple release process

## Release evidence

A release is a traceable chain from reviewed source to tested artifact. Record repository, exact commit SHA, workflow run, artifact name/checksum where produced, target platform/version, and what the check actually covered.

- Maple-Client CI builds the Windows launcher/installer, verifies runtime embedding, builds Fabric mod targets, runs Java/Rust/TypeScript checks, and runs selected Minecraft GameTests.
- Maple-Website CI runs lint/tests, a PostgreSQL integration service, build/API bundling, and verifies a pinned Maple-UI model compiler artifact. Vercel Preview is separate from production.
- Maple-UI CI runs Rust format, clippy, tests, and release builds across Windows, Linux, and macOS. Its compiler release workflow uses immutable source revisions and SHA-256 files.

Inspect the workflow YAML and successful run for current details. A configured workflow is not evidence that it ran.

## Required gates

1. Review the diff and scope; confirm no secrets or generated build output were added.
2. Run affected repository checks and cross-repository contract checks for shared changes.
3. Confirm required CI checks at the exact PR head SHA.
4. Verify artifact contents, target, checksum/signature policy, runtime dependencies, and clean-install behavior appropriate to that release.
5. Verify preview/staging behavior only in isolated environments with explicit test data and credentials.
6. Record known exclusions and rollback/compatibility behavior.

## Environment labels

Use these terms precisely:
- Implemented: code or configuration exists.
- Locally verified: the named command completed in the local environment.
- CI verified: the exact commit’s named workflow completed successfully.
- Preview verified: a non-production deployment was observed.
- Staging verified: the complete flow used isolated staging services and test accounts.
- Production validated: production behavior was specifically observed under an approved process.

Never infer the latter labels from earlier ones.

## Change controls

Database migrations require forward-only, dialect-aware, realistic-history tests and an explicit migration review. Do not run them against production as part of routine development. Deployments, production data access, merging, credential rotation, and publication require explicit task authorization and applicable owner approval. Preserve data and establish rollback/compatibility behavior before changing release artifacts.
