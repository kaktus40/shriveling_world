# Final Countries Flow

## TL;DR
- Canonical domain index: [`docs/domain/README.md`](README.md)
- Country flow is the reference finalization contract for Babylon.
- It mirrors the cone/curve flow structure but stays country-specific.

This document tracks the country path from dataset ingestion to Babylon mesh
consumption.

It is the reference follow-up document for the country domain and the template
to be mirrored by the cone and curve flow documents.

## Flow Diagram

![Final countries flow](diagrams/runtime/final-countries-flow.svg)

## Stage Table

| Stage | Input | Output | Reference | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Dataset ingestion | Dataset files, embedded GeoJSON, profile selection | Prepared dataset | No kernel | No kernel | No kernel | Loads the country source data and diagnostics. |
| Country boundary precompute | GeoJSON features | `CountryRenderPreGeometry[]` | Reference only | No kernel | No kernel | Builds stable topology, UVs, and triangle indices once. |
| Final country kernel | Prepared country geometry, projection start/end, projection mix, extrusion percent | Render-ready country positions | Reference readback path | Yes, via `runWebGl2FinalCountriesPass` | Yes, via `runWebGpuFinalCountriesPass` | Only vertex positions are replayed; indices and UVs stay stable. |
| Babylon adapter | Final country output | Babylon meshes | No kernel | No kernel | No kernel | Injects the final vertices into one mesh per country. |

WebGL2 implementation note:

- the current WebGL2 path is a reusable MRT fragment-shader compute contract;
- the output is read back on the CPU before Babylon mesh updates, so `ReadPixels`
  remains the visible stall point;
- the WebGL2 fullscreen quad must stay bound until the draw call completes;
  otherwise the fragment pass can silently read back zeros even when the inputs
  and uniforms are correct;
- keep the WebGL2 counts texture simple and float-backed when possible; the
  important contract is the Babylon-ready `Float32Array` output, not the
  sampler type itself;
- the same helper contract is intended for future cone and curve final stages.

## Replay Rules

- Dataset change: replay from ingestion.
- Projection change: replay `final-countries`.
- Projection-parameter change: replay `final-countries`.
- Country extrusion change: replay `final-countries`.
- Country opacity change: no replay, only material alpha updates.
- The validation path is reserved for validation; it is not a user-facing profile in the application shell.

## Files Involved

- [`src/lib/compute/shared/final-country-geometry.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/shared/final-country-geometry.ts)
- [`src/lib/compute/webgl2/passes/final-countries/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-countries/index.ts)
- [`src/lib/compute/webgpu/passes/final-countries/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-countries/index.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
- [`docs/domain/final-countries-contract.md`](final-countries-contract.md)
- [`docs/domain/final-cones-flow.md`](final-cones-flow.md)
- [`docs/domain/final-curves-flow.md`](final-curves-flow.md)
