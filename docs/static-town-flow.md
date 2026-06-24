# Static Town Flow

This document tracks the static-town path from dataset preparation to the
reusable city invariants consumed by the later replay stages.

It is the upstream counterpart to the final display flow documents.

## Flow Diagram

![Static town flow](diagrams/runtime/static-town-flow.svg)

## Stage Table

| Stage | Input | Output | CPU | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Prepared dataset | Prepared dataset summary | Static town input | CPU only | No kernel | No kernel | Provides the canonical city and edge lists. |
| Static town precompute | Prepared dataset, sector count, neighbor limit | City invariant buffers | CPU only | No kernel | No kernel | Builds the stable city matrices and overlap candidates. |
| City invariant buffers | Static town output | Reusable spatial invariants | CPU only | No kernel | No kernel | Reused by every later yearly replay. |
| Raw cones precompute | City invariant buffers, yearly dynamic cache | Raw cone buffers | Yes, when accelerated | Yes, via native shader path when available | Yes, via native shader path when available | Consumes the stable invariants without rebuilding them. |
| Dynamic town precompute | City invariant buffers, selected year | Year-keyed dynamic cache | CPU only | No kernel | No kernel | Stores the yearly road alphas and routing state. |

## Replay Rules

- Dataset change: replay `static-town-precompute`.
- Static topology option change: replay `static-town-precompute`.
- Year change: reuse `static-town-precompute`, then replay `dynamic-town-precompute`.

## Files Involved

- [`src/lib/domain/precompute/cpu/static-town-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/cpu/static-town-cpu.ts)
- [`src/lib/domain/precompute/cpu/dynamic-town-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/cpu/dynamic-town-cpu.ts)
- [`docs/browser-gpu-runtime-stage-matrix.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/browser-gpu-runtime-stage-matrix.md)
