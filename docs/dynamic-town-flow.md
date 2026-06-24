# Dynamic Town Flow

This document tracks the yearly dynamic-town cache from the static city
invariants to the yearly state reused by cones and curves.

## Flow Diagram

![Dynamic town flow](diagrams/runtime/dynamic-town-flow.svg)

## Stage Table

| Stage | Input | Output | CPU | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Static town invariants | Stable city matrices and indices | Year seed | CPU only | No kernel | No kernel | The dynamic stage never rebuilds these invariants. |
| Dynamic town precompute | Static town invariants, selected year | Year-keyed cache | CPU only | No kernel | No kernel | Produces road alpha data and the yearly dynamic state. |
| Year-keyed cache | Year data, dynamic buffers | Reusable yearly payload | CPU only | No kernel | No kernel | Canonical source for year-sensitive replay. |
| Raw cones precompute | Year-keyed cache, cone parameters | Raw cone buffers | Yes, when accelerated | Yes, via native shader path when available | Yes, via native shader path when available | The yearly cache is injected before the raw cone pass. |
| Final curves kernel | Year-keyed cache, projection pair, curve settings | Render-ready curve vertices | Yes | Yes, via native final-curves path when available | Yes, via native final-curves path when available | Curves can reuse the cache without rebuilding static town state. |
| Background warming | Spare runtime capacity | Warmed yearly entries | CPU only | No kernel | No kernel | Opportunistically populates future year entries. |

## Replay Rules

- Year change: replay `dynamic-town-precompute`, then downstream stages.
- Cache hit: inject the warmed yearly payload into the downstream replay.
- Cache miss: run the yearly precompute and warm the cache in background.

## Files Involved

- [`src/lib/domain/precompute/cpu/dynamic-town-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/cpu/dynamic-town-cpu.ts)
- [`docs/browser-gpu-runtime-stage-matrix.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/browser-gpu-runtime-stage-matrix.md)
- [`docs/dataset-change-to-render-runtime.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataset-change-to-render-runtime.md)
