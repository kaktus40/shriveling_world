# Final Curves Flow

## TL;DR
- Canonical domain index: [`docs/domain/README.md`](README.md)
- Curves are the year-keyed replay counterpart to countries and cones.
- Keep this file as the curve finalization appendix.

This document tracks the curve path from dataset ingestion to Babylon mesh
consumption.

It is the curve-specific mirror of the country and cone flow documents.

## Flow Diagram

![Final curves flow](diagrams/runtime/final-curves-flow.svg)

## Stage Table

| Stage | Input | Output | Reference | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Dataset ingestion | Dataset files, embedded GeoJSON, profile selection | Prepared dataset | No kernel | No kernel | No kernel | Loads the source bundle and diagnostics. |
| Prepared dataset | Ingested source data | Static dataset summary | Reference only | No kernel | No kernel | Produces stable city, edge, and year data. |
| Static town precompute | Prepared dataset | Static town invariants | Reference precompute | Shader contract | WebGPU parity proof | Builds city matrices and lookup tables; curve controls are reconstructed yearly from the prepared dataset. |
| Dynamic town precompute | Static town invariants, selected year | Year-keyed dynamic cache | Reference precompute | No kernel | No kernel | Keeps a yearly cache of alpha and road state. |
| Scientific curve prerequisites | Merged scientific dataset, timeline, static town, selected year | `ScientificCurvePrecompute` | Reference precompute | No kernel | No kernel | Reads the reduced edge curve atlas, computes `theta`, `modelledSpeedKph`, and historical `speedRatio`. |
| Year-keyed curve prerequisites | Scientific curve prerequisites, curve parameters, projection pair | Curve replay cache | Reference only | No kernel | No kernel | Stores the per-year curve inputs so the final stage can replay quickly. |
| Final curves kernel | Curve replay cache, projection pair, year, curve settings | Render-ready curve vertices | Reference only | Yes, via `final-curves` WebGL2 path when available | Yes, via `final-curves` WebGPU path when available | Only the final curve vertices are replayed; upstream prerequisites remain cached. |
| Babylon curve adapter | Final curve output | Babylon meshes | No kernel | No kernel | No kernel | Injects the final vertices into one mesh per curve. |

## Replay Rules

- Dataset change: replay from ingestion.
- Year change: replay the yearly curve prerequisite cache, then `final-curves`.
- Projection change: replay `final-curves`.
- Projection-parameter change: replay `final-curves`.
- Curve settings change: replay `final-curves`.
- Curve visibility change: no upstream replay, only the Babylon layer.
- The validation path remains available for characterization work, but it is not surfaced in the application shell.

## Scientific Curve Notes

- `getModelledSpeed(theta, speed, terrestrial)` returns source speed for terrestrial modes.
- Aerial links shorter than 2000 km use `earthRadiusKm * theta * speed / 2000`.
- `speedRatio` uses the historical formula `(maxSpeedPerYear[year] * theta) / (2 * modelledSpeed)`.
- Directional controls use the ordered edge pair from the reduced curve atlas, so `A -> B` and `B -> A` preserve the correct P/Q orientation.

## Compliance Note

- The scientific paper and the historical docs agree on the core alpha law.
- `modelledSpeedKph` is an intermediate scientific quantity; `speedRatio` is derived from it.
- The runtime curve contract is edge-major and compact, not pairwise dense.

## Files Involved

- [`docs/runtime/dataflow-dataset-to-render.md`](../runtime/dataflow-dataset-to-render.md)
- [`docs/runtime/dataset-change-to-render-runtime.md`](../runtime/dataset-change-to-render-runtime.md)
- [`docs/domain/gpu-runtime-target-contract.md`](gpu-runtime-target-contract.md)
- [`src/lib/domain/precompute/final-curves-cpu.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/final-curves-cpu.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
