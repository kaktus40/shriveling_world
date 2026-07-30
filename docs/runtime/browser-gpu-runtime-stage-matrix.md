# Browser GPU Runtime Stage Matrix

## TL;DR
- Canonical runtime index: [`docs/runtime/README.md`](README.md)
- This is the replay matrix appendix for stage-to-input contracts.
- It should stay aligned with the dataset-to-render flow.

This document is the operational matrix for the browser GPU runtime used by
`workspace` and `app`.

For the end-to-end dataset-to-render trace, see
[`docs/runtime/dataset-change-to-render-runtime.md`](dataset-change-to-render-runtime.md).
For the upstream static and yearly cache chains, see
[`docs/domain/static-town-flow.md`](../domain/static-town-flow.md) and
[`docs/domain/dynamic-town-flow.md`](../domain/dynamic-town-flow.md).

It answers two questions:

- which data is required by each compute stage;
- which kind of insertion the stage consumes or produces in the runtime
  contract.

The matrix is intentionally aligned with the historical `GPUComputer.calculate()`
model from the main branch:

- one runtime instance stays alive for the full page lifetime;
- successive recomputations reuse that runtime;
- only the minimal affected stage chain is replayed when a parameter changes.

The table also includes the target `final-countries` slot so the
country layer can be tracked as a first-class final stage while the migration
work aligns the code path with the contract.

## Active GPU Entry Points

The following functions are the current runtime entry points that can exploit
browser GPU capabilities directly in the active profiles:

- `computeStaticTownPrecomputeWithWebGpu(...)` and `computeStaticTownPrecomputeWithWebGl2(...)` for static-town preparation.
- `dispatchTpays(...)` for the boundary ray-cast pass in both profiles.
- `prepareRawCones(...)` and `dispatchRawCones(...)` for raw-cone emission.
- `prepareConeIntersections(...)` and `dispatchConeIntersections(...)` for ciseled cone computation.
- `prepareFinalCones(...)` and `dispatchFinalCones(...)` for the final cone projection and UV emission.
- `computeCones(...)` as the application entry point that orchestrates the active GPU path.
- `createBabylonEngine(...)` as the profile switch that selects the underlying GPU-capable engine.

## CPU-To-GPU Candidates

The following functions still spend meaningful CPU time and would benefit the most
from a GPU implementation when the data volume grows:

1. `prepareBoundaryPrecompute(...)` and its internal helpers `generateCountryGeometry(...)`, `buildContourBuffers(...)`, `buildDensifiedContourBuffers(...)`.
1. `computeDynamicTownPrecompute(...)` for yearly link packing and alpha lookup preparation.
1. `buildCompactCurveControls(...)` in `curve-compute-backend.ts` when curve counts become large enough to amortize the extra setup.

These are the only CPU-heavy functions in the active pipelines that still look like
clear GPU wins. The other CPU helpers are mostly small packing / orchestration
steps and should remain on the CPU.

## Pipeline View

| Pipeline | Active GPU functions | CPU functions that still deserve GPU | CPU functions to keep |
| --- | --- | --- | --- |
| Ingestion / prepared dataset | `createBabylonEngine(...)` only provides the runtime; no GPU work here | `prepareDataset(...)` if we ever want to offload pure normalization | `prepareDataset(...)`, `loadAppDataset(...)` |
| Boundary / `tPays` | `dispatchTpays(...)` | `prepareBoundaryPrecompute(...)`, `generateCountryGeometry(...)`, `buildContourBuffers(...)`, `buildDensifiedContourBuffers(...)` | `pointInRing(...)`, `openRing(...)`, `degreesToRadians(...)` |
| Static town | `computeStaticTownPrecomputeWithWebGpu(...)`, `computeStaticTownPrecomputeWithWebGl2(...)` | none in production; the remaining CPU reference lives only in tests and benchmark fixtures | `createNedBasis(...)`, `azimuthRadians(...)`, `angularDistanceRadians(...)` |
| Dynamic town | `computeDynamicTownPrecompute(...)` uses the yearly runtime contract | `computeDynamicTownPrecompute(...)` itself, especially link packing and alpha lookup construction | `buildDynamicTownPrecomputeForYear(...)`-style helpers that only package small annual state |
| Raw cones | `prepareRawCones(...)`, `dispatchRawCones(...)` | none: this stage is already GPU-bound and is the right place to stay | small dispatch orchestration in the backend |
| Cone intersections | `prepareConeIntersections(...)`, `dispatchConeIntersections(...)` | none: this is already the GPU-heavy stage | backend orchestration and resource lifetime management |
| Final cones | `prepareFinalCones(...)`, `dispatchFinalCones(...)` | none: this stage is already GPU-bound | `buildCombinedRawFinalUniformBlock(...)`, `packCityMatricesColumns(...)` |
| Final countries | `runWebGl2FinalCountriesPass` / `runWebGpuFinalCountriesPass` | none in the active runtime | `prepareBoundaryPrecompute(...)` feeds it; the layer controller remains CPU |
| Final curves | `CurveComputeBackend.dispatch(...)` (GPU path) | `buildCompactCurveControls(...)` if curve volume grows enough to amortize upload cost | `buildCurveUniformBlock(...)`, curve controller orchestration |

Summary:

- The only clear remaining GPU migration candidates are boundary precompute, yearly dynamic-town packing, and possibly curve-control packing.
- Static-town is GPU-only in production; the CPU reference now exists only in tests and benchmark fixtures.

## Insertion Legend

- `CPU`: CPU-side preparation or rewrite.
- `U`: uniform or constant buffer.
- `SB`: storage buffer.
- `T`: texture / sampler pair.
- `A`: vertex or instance attribute.
- `TF`: transform feedback output.
- `OUT`: output buffer or renderable geometry buffer.
- `-`: not consumed by this stage.

## Stage Matrix

| Data / contract | ingestion / base-network | prepared-dataset | geojson-boundary-precompute | geojson-boundary-raycast | static-town-precompute | dynamic-town-precompute | raw-cones-precompute | cone-intersections-precompute | final-cones-precompute | final-countries | final-curves-precompute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| source files / dataset manifest | CPU | - | - | - | - | - | - | - | - | - |
| prepared dataset summary / static indices | CPU | U / SB | - | - | - | - | - | - | - | - |
| GeoJSON contours / contour indexes | CPU | SB | T / SB | T / SB | - | - | - | - | - | - |
| city NED2ECEF matrices | - | SB | - | - | SB | - | - | - | - | - |
| pair invariants / overlap candidates | - | SB | - | - | SB | - | - | SB | - | - |
| yearly dynamic alpha cache / road alphas / yearly town state | - | - | - | - | - | U / SB | U / SB | U / SB | U / SB | U / SB |
| annual ciseled rim cache / warmed cone rim data | - | - | - | - | - | - | - | SB / cache | SB / cache | - |
| raw cone parameters | - | - | - | - | - | - | U / SB | U / SB | - | - |
| cone intersection heuristics | - | - | - | - | - | - | - | U / SB | - | - |
| country boundary enable / boundary limit flag | - | - | - | - | - | - | - | - | U / SB | U / SB | - |
| projection mix start / end / percent / start-end settings | - | - | - | - | - | - | - | - | U / SB | U / SB | U / SB |
| country finalization / country start-end projection settings / extrusion percent | - | - | - | - | - | - | - | - | U / SB | U / SB | - |
| curve controls / curve year / coefficient / start-end projection mix | - | - | - | - | - | - | - | - | - | - | U / SB |
| benchmark / diagnostics | CPU | CPU | CPU | CPU | CPU | CPU | CPU | CPU | CPU | CPU | CPU |

## Replay Rules

Use the matrix above to determine the earliest stage that must be replayed when
an input changes.

| Change | Minimal stage to replay | Notes |
| --- | --- | --- |
| dataset / source file set | `ingestion / base-network` | Rebuild the full chain; nothing downstream is reliable. |
| GeoJSON geometry / boundary inputs | `geojson-boundary-precompute` | Replay the boundary precompute, then the dependent raycast and final stages. |
| boundary azimuth sample count | `geojson-boundary-precompute` | The boundary precompute contract changes before the raycast. |
| static town options (`sectorCount`, `neighborLimit`) | `static-town-precompute` | The static neighborhood contract changes, so all dependent stages must be replayed. |
| year / yearly dynamic state | `raw-cones-precompute` | Reuse the persistent runtime and the yearly dynamic cache prepared by `dynamic-town-precompute`, then replay raw cones and downstream stages. The route-level runtime should already be prewarmed so this replay only refreshes uniforms / textures and does not recreate Babylon or the compute session. |
| annual ciseled rim cache hit | `final-cones-precompute` | If the warmed annual rim already exists, inject it into `final-cones` and skip the expensive ciseled pass; otherwise, run `cone-intersections-precompute` on demand and populate the cache in background for future year reuse. |
| annual curve cache hit | `final-curves-precompute` | If the warmed annual curve prerequisites already exist, inject them into `final-curves`; otherwise, rebuild the yearly curve prerequisites on demand and keep the cache warm in background. |
| raw-cone sample count / length / attenuation | `raw-cones-precompute` | Raw cone buffers change, so intersection, final geometry and curves depending on those outputs must be replayed. |
| cone intersection strategy / alpha heuristic | `cone-intersections-precompute` | Keep the same runtime, replay the ciseled / intersection stage and downstream outputs. |
| shared final cone restriction mode (`raw`, `country-only`, `cones-only`, `country-and-cones`) | `final-cones-precompute` | The final cone emission stage chooses one global restriction mode for all cones in the frame: no restriction, only country clipping, only cone-vs-cone clipping, or both. This parameter does not rebuild the upstream caches; it only replays the final emission path and the dependent render buffers. |
| country boundary enable / boundary limit flag | `final-cones-precompute` then `final-countries` | The country clipping decision is applied at final emission time; the country layer can be replayed independently once the final country contract is available and its vertex positions are already ready for Babylon. Stable triangle indices and UVs are not recomputed here. |
| country extrusion percent | `final-countries` | The extrusion slider only changes the final country vertex replay. The stable country topology stays frozen. |
| projection mix or projection settings | `final-cones-precompute`, `final-countries`, `final-curves-precompute` | The final stages consume the selected projection start/end pair and their own parameter blocks; replay only the affected final stage when the change is local, otherwise replay the three final emission stages together. |
| curve parameters / year / projection mix | `final-curves-precompute` | The curve final stage is parameterized by the selected year and projection pair, so only that final stage needs replay when curve visibility or curve parameters change. |
| compute profile (`webgl2`, `webgpu`) | profile-specific warm backend | The active runtime is swapped, but the same stage contract is replayed without re-reading the dataset. The CPU backend remains internal to tests and benchmarks. |

## Practical Consequence

The current application and workspace routes should keep one persistent compute
session each.

As long as the route remains mounted:

- the compute session is warmed on mount so the browser GPU backends are ready
  before the first replay;
- the backend should stay warm;
- edits that belong to one interaction, such as the year rail or the
  projection rail, should be coalesced before the replay request is fired;
- the dataset workspace reuses the same replay coalescing helper for compute
  profile and cone-intersection changes, so a short burst of UI changes still
  resolves to one backend replay;
- changing the year should not recreate the runtime and should reuse the yearly cache already prepared by `dynamic-town-precompute`;
- changing the projection mix should not recreate the runtime;
- changing the profile should only swap the active browser backend, not the
  data contract; the CPU backend stays internal to characterization tests and
  benchmarks;
- the compute passes remain event-driven and replay only from the first affected
  stage.
- cone and curve refreshes triggered by the same year/projection interaction
  should stay on the same replay request so the renderer receives a coherent
  updated frame without an extra runtime pass;
- the loading modal is only tied to explicit dataset loading and must not
  appear for year or projection replays;
- the country-boundary decision remains a final-stage concern and does not
  force a return to the boundary raycast when only the country limit flag
  changes;
- the curve geometry slice is replayed from its own final stage when the curve
  controls or the selected year / projection slice change.
- Babylon support probing must use a throwaway canvas and never consume the
  render canvas itself, otherwise the viewport can self-sabotage its own
  context creation.
- WebGL2 final emission stages currently converge on the same MRT fragment
  shader contract. This makes the country pass a valid reference for the future
  cone and curve passes, but the CPU readback remains the bottleneck to watch.

## Runtime Notes

The current migration already persists the browser runtime and documents the
minimal replay chain. The following points remain intentionally open and should
be revisited before we claim full parity with the historical event-driven GPU
flow:

- `dynamic-town-precompute` is now reused as a yearly cache on the validation path;
  the remaining runtime work is to keep that cache as the single source of
  truth when the browser GPU backends inject the selected year into uniforms or
  textures before replaying downstream passes.
- the annual ciseled rim cache is produced in background so the UI stays
  usable even when a year has not been warmed yet; the cache should be treated
  as an optimization layer that accelerates `final-cones`, not as a hard
  dependency that blocks rendering.
- the canonical yearly dynamic entry should keep at least the following fields:
  `roadAlphaRadians`, `terrestrialLinks`, `cityLinkRanges`,
  `cityLinkDestinationIndexes`, `cityFastestTerrestrialAlphaRadians`;
  `cityLinkOffsets` and `cityLinkCounts` remain internal construction fields.
- the annual cone-alpha dictionary consumed by GPU profiles should expose a
  compact `terrestrialLinks` vec2 buffer plus `cityLinkRanges` per city
  (Uint32Array stride 2: offset, count — single GPU binding).
- the curve pipeline now exposes `final-curves-precompute` as its visible final
  stage, while the internal kernel folder can remain focused on curve geometry.
- the curve parameters already live in a year-keyed cache on the reference precompute
  side, and the final curve stage consumes the selected year and the projection
  mix so it can replay independently of earlier curve preparation when only
  the display mix changes.
- the cone display contract is now split between the dense final cone buffer
  and the Babylon viewport adapter; the adapter keeps a stable per-city
  triangle index buffer and refreshes vertex payloads only when the replay
  state changes.
- the remaining runtime work is to keep the event-driven year/projection flow
  aligned across `app`, `workspace`, CPU, WebGL2 and WebGPU so the same warm
  runtime and replay semantics remain visible at the route level.
- for WebGL2, prefer a generic helper that owns framebuffer creation, color
  attachment setup, draw-buffer selection and targeted `readPixels`; do not
  repeat that plumbing inside each final stage.
