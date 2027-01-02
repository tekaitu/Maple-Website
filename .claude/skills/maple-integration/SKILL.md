---
name: maple-integration
description: Use when a Maple change crosses Website, launcher, Fabric mod, Maple-UI, shared APIs, runtime packages, generated tokens, or release artifacts.
---

# Maple integration

## Scope and responsibilities
Coordinate cross-repository contracts without creating duplicate authority or assuming matching versions.

## Maple context
Website owns HTTP/business authority and cosmetic publication. Client owns desktop/Minecraft integration, token consumers, download/cache behavior, and runtime delivery. Maple-UI owns host-neutral rendering/UI contracts, package validation/compiler, and FFI. Website and Client independently consume package and API schemas.

## Required inspection
Read API-CONTRACTS.md and ARCHITECTURE.md in each touched repo. Find all server routes, shared validators, TypeScript/Rust/Java consumer models, package/version fields, generated token outputs, CI workflows, and release pinning files.

## Workflow
Build a producer-consumer matrix. Record canonical source, schema/version, hashes, compatibility window, fallback/error behavior, and artifact pin for each edge. Change the owner first; update every consumer and fixture in a coordinated series. Test malformed/unavailable/auth-denied paths as well as success. Pin immutable revisions and verify checksums for packaged binaries.

## Quality and verification
No API secret or authorization rule moves into a client. No runtime consumes bytes before schema/hash checks. Existing versions remain compatible or have an explicit migration. State which repos and exact SHAs were validated.

## Common failure patterns
Updating only one consumer; changing package canonicalization independently; promoting a CI artifact as a release; using mocked requests to claim full E2E; assuming generated token outputs are safely reproducible.

## Required report
Producer/consumer map, files by repo, compatibility and pin changes, exact tests/CI per SHA, and blocked/unverified edges.

## References
API-CONTRACTS.md, ARCHITECTURE.md, DESIGN-SYSTEM.md, RELEASE-PROCESS.md.
