# Final Curves Flow

This document tracks the curve path from dataset ingestion to Babylon mesh
consumption.

It is the curve-specific mirror of the country and cone flow documents.

## Flow Diagram

![Final curves flow](diagrams/runtime/final-curves-flow.svg)

## Stage Table

| Stage | Input | Output | CPU | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Dataset ingestion | Dataset files, embedded GeoJSON, profile selection | Prepared dataset | No kernel | No kernel | No kernel | Loads the source bundle and diagnostics. |
| Prepared dataset | Ingested source data | Static dataset summary | CPU only | No kernel | No kernel | Produces stable city, edge, and year data. |
| Static town precompute | Prepared dataset | Static town invariants | CPU only | No kernel | No kernel | Builds the persistent spatial invariants reused downstream. |
| Dynamic town precompute | Static town invariants, selected year | Year-keyed dynamic cache | CPU only | No kernel | No kernel | Keeps a yearly cache of alpha and road state. |
| Year-keyed curve prerequisites | Dynamic cache, curve parameters, projection pair | Curve replay cache | CPU only | No kernel | No kernel | Stores the per-year curve inputs so the final stage can replay quickly. |
| Final curves kernel | Curve replay cache, projection pair, year, curve settings | Render-ready curve vertices | Internal oracle only | Yes, via `final-curves` WebGL2 path when available | Yes, via `final-curves` WebGPU path when available | Only the final curve vertices are replayed; upstream prerequisites remain cached. |
| Babylon curve adapter | Final curve output | Babylon meshes | No kernel | No kernel | No kernel | Injects the final vertices into one mesh per curve. |

## Replay Rules

- Dataset change: replay from ingestion.
- Year change: replay the yearly curve prerequisite cache, then `final-curves`.
- Projection change: replay `final-curves`.
- Projection-parameter change: replay `final-curves`.
- Curve settings change: replay `final-curves`.
- Curve visibility change: no upstream replay, only the Babylon layer.
- The CPU path remains available for characterization tests and benchmarks, but it is not surfaced in the application shell.

## Files Involved

- [`docs/dataflow-dataset-to-render.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataflow-dataset-to-render.md)
- [`docs/dataset-change-to-render-runtime.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataset-change-to-render-runtime.md)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
