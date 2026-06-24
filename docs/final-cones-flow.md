# Final Cones Flow

This document tracks the cone path from dataset ingestion to Babylon mesh
consumption.

It mirrors the country flow and provides the cone-specific contract that the
runtime matrix and replay rules should follow.

## Flow Diagram

![Final cones flow](diagrams/runtime/final-cones-flow.svg)

## Stage Table

| Stage | Input | Output | CPU | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Dataset ingestion | Dataset files, embedded GeoJSON, profile selection | Prepared dataset | No kernel | No kernel | No kernel | Loads and validates the source bundle. |
| Prepared dataset | Ingested source data | Static dataset summary | CPU only | No kernel | No kernel | Produces stable city and edge indices. |
| Static town precompute | Prepared dataset | Static town invariants | CPU only | No kernel | No kernel | Builds the persistent spatial invariants reused downstream. |
| Dynamic town precompute | Static town invariants, selected year | Year-keyed dynamic cache | CPU only | No kernel | No kernel | Keeps a yearly cache of alpha and road state. |
| Raw cones precompute | Dynamic cache, cone parameters | Raw cone buffers | Yes, when accelerated | Yes, via native shader path when available | Yes, via native shader path when available | Computes the yearly cone basis and feeds the ciseled pass. |
| Cone intersections precompute | Raw cones, heuristic inputs | Ciseled rim cache | Yes, when accelerated | Yes, when profile supports it | Yes, when profile supports it | Produces the annual ciseled rim and cacheable pruning data. |
| GeoJSON boundary precompute and raycast | GeoJSON boundary contract, azimuth samples | Boundary buffers | CPU only | No kernel | No kernel | Decides the country clipping mask used by the final emission. |
| Final cones kernel | Ciseled rim cache, boundary buffers, projection pair, restriction mode | Render-ready cone vertices | Yes | Yes, via `runWebGl2FinalConePass` | Yes, via `runWebGpuFinalConePass` | Only the final render vertices are replayed; stable topology stays frozen. |
| Babylon cone adapter | Final cone output | Babylon meshes | No kernel | No kernel | No kernel | Injects the final vertices into one mesh per cone. |

## Replay Rules

- Dataset change: replay from ingestion.
- Year change: replay from `raw-cones-precompute` unless the yearly cache is
  already warm, then continue through the final stages.
- Projection change: replay `final-cones`.
- Projection-parameter change: replay `final-cones`.
- Global restriction mode change: replay `final-cones`.
- Boundary toggle change: replay `final-cones`.
- Cone intersection heuristic change: replay `cone-intersections-precompute`
  and downstream stages.

## Files Involved

- [`src/lib/compute/webgl2/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-cones/index.ts)
- [`src/lib/compute/webgpu/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-cones/index.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
- [`docs/dataflow-dataset-to-render.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataflow-dataset-to-render.md)
- [`docs/dataset-change-to-render-runtime.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataset-change-to-render-runtime.md)
