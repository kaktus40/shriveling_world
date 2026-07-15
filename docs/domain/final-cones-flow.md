# Final Cones Flow

## TL;DR
- Canonical domain overview: [`docs/domain/README.md`](README.md)
- Step 2 produces `annualConeAlphaDictionaryByYear` and `annualTPaysByYear`.
- Step 2Bis produces the annual tCones map for the current year.
- Step 3 combines `tPays + tCones` with shared projection.
- **Statut T1 :** `tPays` (reference + GPU + tests) ✅ ; `annualConeAlphaDictionaryByYear` (type + builder) ✅.
- **Statut T2 :** `tCones` scalaire (2 profils runtime) ✅ ; `stabilityLimit` + `neighborLimit` paramétrables utilisateur ✅.

This document tracks the cone path from dataset ingestion to Babylon mesh
consumption.

It mirrors the country flow and provides the cone-specific contract that the
runtime matrix, replay rules, e2e coverage, and benchmark gates should follow.

## Flow Diagram

![Final cones flow](diagrams/runtime/final-cones-flow.svg)

## Stage Table

| Stage | Input | Output | Reference | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Dataset ingestion | Dataset files, embedded GeoJSON, profile selection | Prepared dataset | No kernel | No kernel | No kernel | Loads and validates the source bundle. |
| Prepared dataset | Ingested source data | Static dataset summary | Reference only | No kernel | No kernel | Produces stable city and edge indices. |
| Static town precompute | Prepared dataset | Static town invariants | Reference precompute | No kernel | No kernel | Builds the persistent spatial invariants reused downstream. |
| Dynamic town precompute | Static town invariants, selected year | Year-keyed dynamic cache | Reference precompute | No kernel | No kernel | Keeps a yearly cache of alpha and road state. |
| Step 2: Cone enrichment | Prepared dataset, selected year, boundary payload | `annualConeAlphaDictionaryByYear` + `annualTPaysByYear` | Reference precompute | No kernel | No kernel | Produces annual alpha, compact terrestrial link buffers, and country-limit inputs derived from the current boundary payload. |
| Step 2Bis: Annual cone cache | Static invariants, annual alpha dictionary, stability limit, neighbor limit | annual tCones map | Exhaustive GPU reference | Bidirectional only (cache rim between adjacent faces) | Bidirectional only (cache rim between adjacent faces) | Computes scalar `tCones` per city and azimuth. `stabilityLimit` (def 32) controls radial walk depth; `neighborLimit` (def 8) controls neighbor graph size. |
| Step 3: Final cone geometry | Annual alpha, `tPays`, `tCones`, projection, user scale | Render-ready cone vertices, UVs, display positions | Yes | Yes | Yes | Rebuilds `rim_ecef`, then applies the effective restriction and the shared projection helpers. |
| Babylon cone adapter | Final cone output | Babylon meshes | No kernel | No kernel | No kernel | Injects the final vertices into one mesh per cone. |

## Replay Rules

- Dataset change: replay from ingestion.
- Year change: replay from Step 2, then Step 2Bis if the yearly cache is not warm, then Step 3.
- Projection change: replay Step 3.
- Projection-parameter change: replay Step 3.
- Global restriction mode change: replay Step 3.
- Boundary toggle change: replay Step 3.
- `stabilityLimit` change: replay Step 2Bis and Step 3.
- `neighborLimit` change: replay from static-town precompute (entire neighbor graph rebuilt) and downstream stages.
- Cone intersection heuristic change: replay Step 2Bis and downstream stages.
- Final restriction mode change: replay Step 3 only.
- `userScale` change: replay Step 3 only.

## Validation And Benchmarks

- Reduced e2e must prove cone visibility and replay behavior on at least WebGL2.
- Deno parity tests must cover the reduced cone kernels directly: `raw-cones` WebGPU vs WebGL2, `cone-intersections` WebGPU vs WebGL2, and the chained `raw-cones -> cone-intersections` path.
- Parity e2e must compare the exhaustive GPU reference, WebGL2, and WebGPU on the bundled test dataset when available.
- `benchmark/e2e` must keep `app-profile-benchmark`, `cone-benchmark`, and `cone-intersection-benchmark` explicit.
- `app-profile-benchmark` should separate country and cone matrices.

## Files Involved

- [`src/lib/compute/webgl2/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-cones/index.ts)
- [`src/lib/compute/webgpu/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-cones/index.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
- [`docs/runtime/dataflow-dataset-to-render.md`](../runtime/dataflow-dataset-to-render.md)
- [`docs/runtime/dataset-change-to-render-runtime.md`](../runtime/dataset-change-to-render-runtime.md)
