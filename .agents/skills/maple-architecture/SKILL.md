---
name: maple-architecture
description: Use when mapping Maple repository boundaries, changing module ownership, proposing a cross-repository design, or reviewing an architecture decision.
---

# Maple architecture

## Scope and responsibilities
Map current behavior and ownership before proposing code. Preserve module boundaries and make unresolved decisions explicit.

## Maple context
Website owns identity, authorization, API, persistence, entitlements, and R2 publication. Client owns Tauri desktop and Minecraft host integration. Maple-UI owns host-neutral Rust UI, FFI, transport, and runtime package parsing. The mod and launcher are in Maple-Client but have separate lifecycles.

## Required inspection
Read root AGENTS.md and ARCHITECTURE.md. Inspect source callers/owners, project manifests, tests, CI, and all consumers of changed HTTP, file, JNI/C ABI, package, or database contracts. Verify old docs against source.

## Workflow
Draw the current data/control path. List invariants, serialization, trust boundaries, platform/version scope, failure behavior, and compatibility consumers. Compare with existing abstractions. Present alternatives only where an unresolved owner decision exists. Make the smallest approved change and update contracts and tests with it.

## Quality and verification
No circular crate or service ownership, no duplicate authority, no host APIs in host-neutral Maple-UI, and no client-owned authorization. Verify affected builds/tests and cross-repository consumers.

## Common failure patterns
Treating plans as implementation; adding a parallel manager; moving Website authority into a client; breaking a version adapter; claiming every platform is supported from workspace CI.

## Required report
Current boundary, files and owners inspected, chosen design, compatibility impact, checks and results, and unresolved decisions.

## References
ARCHITECTURE.md, API-CONTRACTS.md, ENGINEERING-WORKFLOW.md.
