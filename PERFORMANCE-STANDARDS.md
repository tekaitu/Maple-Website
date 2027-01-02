# Maple performance standards

## Measure before changing

Tie a performance concern to a user-visible workload, target hardware/runtime, and repeatable measurement. Record baseline, sample count, percentile or aggregate used, and the measurement boundary. Make the smallest change that addresses measured cost and repeat the same workload.

Do not convert one development machine’s result into a cross-platform promise. Avoid arbitrary timing thresholds in unit tests; use benchmarks or environment-qualified integration checks.

## Maple-specific guidance

- Minecraft rendering and input callbacks are latency-sensitive. Keep blocking HTTP, disk, package parsing, and compilation off the game/render thread. Preserve correct host-thread requirements for font callbacks and GPU resource creation.
- Maple-UI has a ui_hot_paths benchmark covering layout, input, component state, draw command generation, and transport encoding. The Minecraft GameTest instrumentation measures CPU-side frame work, not GPU time.
- Launcher frontend work crosses a Tauri IPC boundary. Batch calls where possible and keep long filesystem/process/network work in Rust worker/async tasks with bounded timeouts and clear cancellation/error state.
- Website handlers should bound request and asset sizes, avoid repeated N+1 reads, use existing cache/ETag behavior where valid, and avoid expensive parsing on unbounded request inputs.
- Cosmetic compilation and package hash validation belong in publication/download paths, not per-frame rendering.

## Verification

Use existing benches, profiling hooks, logs, and GameTests before introducing a new profiler or benchmark dependency. Record machine, OS, runtime, build mode, data size, warmup, sample count, and p50/p95/p99 as appropriate. Compare correctness and resource use as well as elapsed time.

No universal Maple latency or memory budget has been established by the inspected repositories. Any new budget must identify the measured operation, supported environments, threshold rationale, and CI stability plan before it is enforced.
