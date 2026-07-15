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
| Prepared dataset | Scientific prepared dataset summary | Static town input | Reference only | No kernel | No kernel | Provides canonical city and edge lists after `master` / `toBabylon` enrichment. |
| Static town precompute | Prepared dataset, sector count, neighbor limit | City invariant buffers | Reference precompute | GPU pair-matrix where practical, reference top-k | GPU pair-matrix, reference top-k phase 1 | Builds stable city matrices, pair invariants, curve P/Q controls, and overlap candidates. |
| City invariant buffers | Static town output | Reusable spatial invariants | Reference precompute | Profile-specific buffers | Profile-specific buffers | Reused by every later yearly replay. |
| Raw cones precompute | City invariant buffers, yearly dynamic cache | Raw cone buffers | Yes, when accelerated | Yes, via native shader path when available | Yes, via native shader path when available | Consumes the stable invariants without rebuilding them. |
| Dynamic town precompute | City invariant buffers, selected year | Year-keyed dynamic cache | Reference only | No kernel | No kernel | Stores the yearly road alphas and routing state. |

## Replay Rules

- Dataset change: replay `static-town-precompute`.
- Static topology option change: replay `static-town-precompute`.
- Year change: reuse `static-town-precompute`, then replay `dynamic-town-precompute`.

## Scientific Rewrite Notes

- The reference path remains the precompute path for now.
- `cityNed2EcefMatrices` should stay a single `cityCount * 16` matrix buffer.
- The city A x city B table must also produce curve midpoint, point P, point Q, and `theta`.
- WebGPU static-town matrix, pair invariant and curve-control outputs are validated against the reference path by a browser readback parity proof.
- WebGL2 has the static-town transform-feedback shader contract; it keeps reference top-k neighbor selection by sector.
- WebGPU may move top-k neighbor selection to GPU later, but phase 1 keeps reference top-k.
- Detailed checklist: [`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

## Files Involved

- [`src/lib/domain/precompute/static-town-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/static-town-cpu.ts)
- [`src/lib/domain/precompute/dynamic-town-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/dynamic-town-cpu.ts)
- [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](../runtime/browser-gpu-runtime-stage-matrix.md)
