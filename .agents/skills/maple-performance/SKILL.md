---
name: maple-performance
description: Use when investigating a Maple latency, frame-time, startup, memory, payload, database, cache, or build-time concern.
---

# Maple performance

## Scope and responsibilities
Establish a reproducible baseline and optimize a measured bottleneck without weakening correctness, security, or user-visible behavior.

## Maple context
Maple-UI benchmarks layout/input/component/paint/transport hot paths. Client contains native and Minecraft frame instrumentation; rendering on the game thread is sensitive. Website has API/database/asset paths and bounded compiler/download work. No universal cross-platform Maple budget is established.

## Required inspection
Read PERFORMANCE-STANDARDS.md. Find existing counters, benches, cache policy, async/thread boundaries, request limits, and CI measurements. Identify target platform, data shape, cold/warm state, and the exact code path.

## Workflow
Reproduce with a stable workload. Capture baseline and variance. Profile before editing. Change one bottleneck, then rerun identical measurements and relevant correctness tests. Evaluate CPU, allocations, I/O, network, memory, and tail latency where relevant. Keep expensive parse/network/disk work away from frame callbacks.

## Quality and verification
Measurements compare equivalent builds and inputs. Report sample count, hardware/runtime, percentiles, and measurement boundary. Avoid unsupported FPS claims and flaky timing thresholds.

## Common failure patterns
Optimizing from intuition, timing unrelated code, measuring only average, moving work to a thread without host-thread safety, bypassing validation/cache invalidation, or treating a single-host result as a universal budget.

## Required report
Workload, baseline, profiler/measurement, change, before/after data, correctness checks, environment limits, and follow-up.

## References
PERFORMANCE-STANDARDS.md; Maple-UI repository: `docs/BENCHMARKS.md`; Maple-Client repository: `fabric-mod/src/gametest/java/dev/mapleclient/client/gametest/MapleScreenshotTest.java`.
