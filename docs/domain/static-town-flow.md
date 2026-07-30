# Static Town Flow

## TL;DR
- Canonical domain index: [`docs/domain/README.md`](README.md)
- Static-town produces the reusable city invariants for cones and curves.
- This is the upstream contract before yearly replay.

This document tracks the static-town path from dataset preparation to the
reusable city invariants consumed by the later replay stages.

It is the upstream counterpart to the final display flow documents.

## Flow Diagram

![Static town flow](diagrams/runtime/static-town-flow.svg)

## Stage Table

| Stage | Input | Output | Reference | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Prepared dataset | Scientific prepared dataset summary | Static town input | Runtime input | No kernel | No kernel | Provides canonical city and edge lists after `master` / `toBabylon` enrichment. |
| Static town precompute | Prepared dataset, sector count, neighbor limit | GPU-native static-town contract | Runtime precompute | GPU-only | GPU-only | Builds city matrices, nearest-neighbor atlas, and lookup tables; pairwise work stays internal to the build. |
| City invariant buffers | Static town output | Reusable spatial invariants | Reference precompute | Profile-specific buffers | Profile-specific buffers | Reused by every later yearly replay. |
| Raw cones precompute | City invariant buffers, yearly dynamic cache | Raw cone buffers | Yes, when accelerated | Yes, via native shader path when available | Yes, via native shader path when available | Consumes the stable invariants without rebuilding them. |
| Dynamic town precompute | City invariant buffers, selected year | Year-keyed dynamic cache | Runtime precompute | No kernel | No kernel | Stores the yearly road alphas and routing state. |

## Replay Rules

- Dataset change: replay `static-town-precompute`.
- Static topology option change: replay `static-town-precompute`.
- Year change: reuse `static-town-precompute`, then replay `dynamic-town-precompute`.

## Scientific Rewrite Notes

- `cityNed2EcefMatrices` stays a single `cityCount * 16` matrix buffer.
- The runtime output keeps only the lookup data needed by downstream shaders; dense pairwise work stays internal to the build.
- WebGPU static-town outputs are validated by browser readback in parity mode.
- WebGL2 uses the same production contract through transform feedback.
- The CPU reference is test-only; production static-town is GPU-only.
- Detailed checklist: [`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

## Files Involved

- [`src/lib/compute/backends/static-town-runtime.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/backends/static-town-runtime.ts)
- [`src/lib/domain/precompute/dynamic-town.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/dynamic-town.ts)
- [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](../runtime/browser-gpu-runtime-stage-matrix.md)
