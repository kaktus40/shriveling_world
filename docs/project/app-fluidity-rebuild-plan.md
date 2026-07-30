# App Fluidity Rebuild Plan

## TL;DR

- One canonical project document, this file.
- One cone lot chain: `T1 = tPays + annual alpha dictionary`, `T2 = tCones scalar`, `T3 = final cone geometry`, `T4 = parity`, `T5 = cleanup`.
- The yearly alpha source already exists as `preparedDataset.yearlyRoadAlphaRadians`; T1 implements the concrete `annualConeAlphaDictionaryByYear` contract as a global `terrestrialLinks` buffer plus per-city `cityLinkRanges` (compact vec2<u32> stride 2: offset, count) before any T2 work starts.
- The cone runtime must only consume inputs produced by earlier lots.
- Other `docs/project/*.md` files are appendices and should point back here.

This branch is a clean restart for the operational `app` surface.

The migration branch at `/home/abdou/workspace/shriveling_world_migration` remains
the source of truth for:

- kernel contracts;
- replay rules;
- stage matrix;
- Babylon adapter expectations;
- documented runtime behavior.

## Objective

Rebuild the application around one priority only: fluidity.

The app must feel immediate when the user changes:

- year;
- projection mix;
- projection parameters;
- compute profile;
- display toggles.

The target behavior is the historical `master` runtime model:

- one persistent runtime per profile;
- one persistent scene context;
- one stable set of programs and buffers;
- minimal replay from the first affected stage;
- no full reload for local interaction changes.

The application scene is fed by three parallel business pipelines built from
the same dataset:

- cones;
- curves;
- countries.

These pipelines must remain independent in their internal replay boundaries
while still being coordinated for shared events, so a dataset or year change
can replay the three branches in parallel before Babylon consumes the final
outputs.

## Order Of Geometry Lots

The next business sequence to follow is fixed as:

1. cones;
2. curves.

This order is the guide for the remaining geometry lots and their e2e
checks.

## Resumption Status

 The country pipeline is considered mature and the cones and curves pipelines
 are now implemented in the runtime. The remaining work is mostly replay/
 topology tightening, parity cleanup, and keeping the documentation aligned with
 the current code.

Already in place:

- application shell, routing, launch panel, and loading modal;
- persistent compute session with a coalesced replay scheduler and dirty gate;
- city markers adapter (Babylon);
- country pipeline end to end: ingestion, preparation, geojson meshing, and a
  real `final-countries` GPU pass for both WebGPU and WebGL2, plus the
  validation path;
- cone adapter and curve adapter are both present in the Babylon viewport and
  consume the persistent replay boundary;
- cone pipeline T2 has reduced parity coverage in Deno: `raw-cones` WebGPU vs
  WebGL2, `cone-intersections` WebGPU vs WebGL2, and the chained
  `raw-cones -> cone-intersections` path all pass on a reduced synthetic
  fixture;
- synthetic country texture (earth map plus boundary overlay), one mesh per
  country, stable triangle indices and UVs injected once;
- shared projection kernels (seven projections plus blend) for both WGSL and
  GLSL;
- bundled-fixture e2e coverage and a profile benchmark harness.

Not yet in place (the remaining work):

- finish tightening the replay/topology boundaries now that the application runtime is
  wired end to end;
- close the remaining benchmark/validation cleanup items that still mention the
  historical runtime implementation;
- finish the remaining parity and characterization checks for the cone and
  curve pipelines where the docs still lag the code;
- keep the project docs aligned with the current split between replay, topology,
  and reset.

Known defects to fix before extending (see Lot 0):

- [x] `vite.config.js` declares a non-existent `src/workers/compute-worker.ts`;
- [x] `scripts/dataset-files.ts`, `characterize-datasets.ts`, and
  `create-reduced-dataset-fixtures.ts` import symbols that no longer exist;
- [x] the e2e selector `year-select` does not match `AppYearRail.svelte`;
- [x] `shader_tmp.wgsl` at the repo root is an obsolete draft — removed.

## Reference Rules

The following rules are fixed by the migration documentation and must be
respected in the rebuild:

- `dynamic-town-precompute` owns the year-keyed cache;
- `raw-cones-precompute` is the first replay point for year changes and the home of the annual warmup cache;
- `final-cones-precompute` owns the four-state global restriction mode;
- `final-countries` and `final-curves-precompute` consume the same
  projection pair contract;
- Babylon receives ready-to-display geometry and must not recreate the full
  scene on each interaction;
- the validation path remains available for characterization,
  but it is not exposed to the end user in the application shell;
- country meshes are cleared and regenerated once at the end of stage 2 after
  dataset ingestion and preparation have stabilized;
- the country render contract is the synthetic texture composed from the earth
  map and the boundary overlay, with one Babylon mesh per country.
- the country final stage only reprojects vertex positions and extrusion depth;
  stable country triangle indices and UVs are frozen after stage 2 and are
  injected once when the Babylon country mesh list is created.

## Profile Independence And Per-Profile Contracts

The two runtime profiles are written independently. Their internal GPU
contracts do not have to match. What must match is:

- the stage decomposition (the same named stages in the same order);
- the boundary contract of each stage (what it consumes and what it emits);
- the geometry contract of the display-ready buffers handed to Babylon.

Concretely, the WebGPU path may use storage buffers, compute shaders, and its
own bind group layouts, while the WebGL2 path uses transform feedback or
packed textures with its own layouts. They do not need to share a single GPU
buffer abstraction, and they must not be forced behind a shared GPU contract
layer if that layer adds orchestration cost.

The shared surface between profiles is intentionally limited to:

 - the canonical stage names and replay rules (see Reference Rules);
 - the domain-level stage boundary contract: for each stage, its input buffers,
   output buffers, units, and the replay trigger that re-enters at this stage;
- the validation path, which remains the source of truth for numerical parity;
 - the Babylon adapter input contract (one `Float32Array` per object family).

This favors a thinner shared layer and profile-local implementations, because
the objective is reactivity, not backend symmetry. The only thing that must
stay symmetric across profiles is the replay boundary: a given interaction must
re-enter at the same logical stage regardless of the active profile, and
Babylon must receive updated geometry within the same frame budget.

## Rebuild Phases

### Phase 1: Minimal shell

- restore only the application shell structure;
- keep a single visible landing surface for `app`;
- wire a dummy loading path and a blank scene placeholder;
- ensure no automatic dataset loading happens on route entry.

### Phase 2: Persistent runtime

- recreate the compute runtime as a long-lived object;
- warm all eligible profiles at startup;
- preserve contexts, programs, and textures;
- make year and projection updates mutate inputs only.

### Phase 3: Replay boundaries

- split dataset load from runtime replay;
- isolate the minimal replay chain for year changes;
- isolate the minimal replay chain for projection changes;
- keep the replay scheduler coalesced and deterministic.

### Phase 4: Babylon adapters

- reintroduce city, country, cone, and curve adapters one family at a time;
- keep mesh creation and mesh refresh responsibilities explicit;
- avoid decorative scene objects that do not support the business geometry.

### Phase 5: Tests and measurements

- add bundled-fixture e2e coverage first;
- validate Babylon mesh generation after dataset load;
- validate year and projection replay latency;
- compare the new behavior against the historical `master` behavior.

## Working Rule

Do not rebuild convenience features before the fluidity baseline is restored.
If a feature increases orchestration cost without improving the render flow,
it stays out until the baseline is stable.

## Execution Red Thread

This is the practical order to follow while rebuilding the branch.

1. Recreate the smallest possible `app` shell.
- keep one route entry point only;
- no automatic dataset load;
- no decorative scene objects;
- visible empty-state feedback only.

2. Restore a persistent compute runtime.
- one warmed backend per eligible profile;
- long-lived contexts and programs;
- stable textures and buffers;
- no recreation on year/projection changes.

3. Reintroduce replay boundaries.
- dataset load stays a one-shot operation;
- year changes replay from the annual cache;
- projection changes replay only the final geometry stages;
- projection parameter edits remain local and do not restart the whole pipeline.

4. Rebuild Babylon adapters one family at a time.
- cities first;
- then countries;
- then cones;
- then curves;
- each adapter only consumes ready geometry.

5. Add bundled-fixture e2e coverage as soon as one visible path exists.
- explicit dataset load;
- Babylon mesh generation;
- year replay;
- projection replay;
- no hidden full reloads.

6. Compare against the historical `master` behavior.
- keep the old branch as the comparison baseline for responsiveness;
- validate that the new path preserves the same interaction feel;
- stop adding product extras until the baseline is fluid.

## Detailed Technical Lots

### Lot 1: Shell and routing

- [ ] Recreate the minimal `app` route entry.
- [ ] Keep `workspace` and other views out of the initial boot path.
- [ ] Ensure no dataset is loaded automatically on route entry.
- [ ] Add a clear empty state for the first screen.
- [ ] Keep the initial UI free of decorative scene objects.

### Lot 2: Persistent runtime

- [ ] Instantiate one compute runtime per eligible profile.
- [ ] Warm the runtime as part of app startup.
- [ ] Keep contexts, programs, textures, and buffers alive across interactions.
- [ ] Avoid runtime recreation when only year or projection changes.
- [ ] Preserve a stable backend selection contract.

### Lot 3: Replay rules

- [ ] Formalize the event contract for dataset, year, projection mix, projection parameters, profile, and display toggles.
- [ ] Make dataset load the only operation that can rebuild the full workspace snapshot.
- [ ] Make year changes start from the annual cache.
- [ ] Make projection changes replay only the final geometry chain.
- [ ] Keep projection parameter edits local to the same replay chain.
- [ ] Coalesce rapid UI changes into a single replay request.

### Lot 4: Annual caches and warm-up

- [ ] Restore the annual cache as a first-class input for replay.
- [ ] Keep annual cache entries year-keyed and radians-first inside the runtime;
      convert only at the UI boundary.
- [ ] Make the cache a source of acceleration, not a blocking dependency.
- [ ] Prewarm the annual data in the background after dataset load.
- [ ] Make cache miss handling explicit and recoverable.
- [ ] Keep the cache contract aligned with the documented stage matrix.

### Lot 5: Babylon adapters

- [x] Reintroduce city markers as the first visible adapter.
- [x] Reintroduce country meshes as a separate adapter family.
- [ ] Reintroduce cones as a dedicated adapter family (see Cone And Curve
      Resumption Plan, Lot C2).
- [ ] Reintroduce curves after the other geometry families are stable (see
      Lot V1).
- [x] Ensure Babylon consumes ready geometry only.
- [x] Avoid decorative meshes that do not serve the business flow.
- [x] Clear the Babylon country mesh list and rebuild it once at the end of
      stage 2, with one mesh per country.
- [x] Keep the country adapter aligned with the historical two-layer extrusion
      model: fixed upper layer, lower layer extruded toward the Earth center
      up to the canonical application limit.
- [x] Keep the country material as one synthetic texture built from the earth
      map and the country boundary overlay, with opacity driven by one slider.

### Lot 5b: Cone Path Detail

This lot must respect the stage contract documented in
[`docs/domain/final-cones-flow.md`](../domain/final-cones-flow.md).

The cone pipeline runs in parallel with the curve and country pipelines from
the same dataset, and replay scheduling must keep that fan-out explicit.

#### Lot T Delivery Chain

| Lot | Input already implemented | Output produced | Depends on | Statut |
|---|---|---|---|---|---|---|
| T1 | `preparedDataset.yearlyRoadAlphaRadians`, static town invariants, country contours | `tPays` + annual alpha dictionary (`annualConeAlphaDictionaryByYear`) | none | ✅ Terminé |
| T2 | `tPays` + annual alpha dictionary | scalar `tCones` cache, `stabilityLimit` + `neighborLimit` user params | T1 | ✅ Terminé |
| T3 | `tPays` + `tCones` + shared projection helpers | final cone geometry + UVs + display positions | T1, T2 | ✅ Terminé |
| T4 | T3 outputs | validation/WebGL2 conformity for final geometry | T1, T2, T3 | ✅ Terminé |
| T5 | T1-T4 outputs and legacy code paths | cleanup of dead shaders and dispatch paths | T1-T4 | ⏳ En cours |

- [ ] Keep dataset ingestion as the only entry point that can rebuild the full workspace snapshot.
- [ ] Preserve the prepared dataset as the stable source for city indices, edge indices, and profile selection.
- [ ] Keep the static-town stage responsible for the persistent spatial invariants reused downstream.
- [ ] Ensure city matrices and ordered-pair invariants remain stable across yearly replay.
- [x] Keep `raw-cones` pinned to the maximum allowed `coneLength`; move the effective `coneLength` control to `final-cones`.
- [ ] Keep auditing which event-stable invariants can stay GPU-resident across year, projection, restriction, and boundary changes.
- [ ] Keep the annual raw-rim cache in GPU-ready form so replay does not repack CPU buffers before intersections/final-cones.
- [ ] Keep T1 responsible for `tPays` and the annual alpha dictionary required by `tCones`.
- [ ] Keep T2 responsible for scalar `tCones` and the `stabilityLimit` replay boundary.
- [x] Keep T3 limited to final cone emission and projection mutualization.
- [x] In T3, compute `rim_ecef` before selecting the effective restriction, and reuse the same rim formula as Step 2Bis through a shared helper when needed.
- [x] T3 starts from the proven scalar `tCones` probe and extends the final geometry path, not re-opening T2.
- [ ] Preserve the validation path, bidirectional GPU walk, and benchmark contracts as comparable profiles.
- [ ] Keep the boundary raycast contract separate from cone intersection heuristics.
- [ ] Keep the final cone stage limited to render-ready vertex emission.
- [ ] Preserve the global restriction mode as the canonical runtime parameter for cones.
- [ ] Make Babylon consume only the final cone output.
- [ ] Keep one mesh per cone and avoid recreating the whole scene on local replay.
- [ ] Keep the cone branch replayed in parallel with the curve and country branches for shared events that affect all three pipelines.
- [ ] Add bundled-fixture e2e coverage for the cone path in `app`.
- [ ] Validate dataset load, year replay, projection replay, and restriction-mode replay with Playwright.

#### Cone Replay Rules

- [ ] Dataset change: replay from ingestion.
- [ ] Year change: replay from `raw-cones-precompute` unless the yearly cache is already warm.
- [ ] Projection change: replay `final-cones`.
- [ ] Projection-parameter change: replay `final-cones`.
- [ ] Global restriction mode change: replay `final-cones`.
- [ ] Boundary toggle change: replay `final-cones`.
- [ ] `stabilityLimit` change: replay `cone-intersections-precompute` and downstream stages.
- [ ] `neighborLimit` change: replay `static-town-precompute` and downstream stages (entire neighbor graph rebuilt).
- [ ] Cone intersection heuristic change: replay `cone-intersections-precompute` and downstream stages.
- [ ] Shared dataset or year changes: replay the cone, curve, and country pipelines in parallel, then hand the resulting buffers to Babylon together.

#### Cone Lot Files

- Lot T follows the validated implementation order:
  - T1: `tPays` + annual alpha dictionary
  - T2: scalar `tCones` cache
  - T3: mutualized projection and final cone geometry

- [`docs/domain/final-cones-flow.md`](../domain/final-cones-flow.md)
- [`src/lib/compute/webgl2/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-cones/index.ts)
- [`src/lib/compute/webgpu/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-cones/index.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
- [`docs/runtime/dataflow-dataset-to-render.md`](../runtime/dataflow-dataset-to-render.md)
- [`docs/runtime/dataset-change-to-render-runtime.md`](../runtime/dataset-change-to-render-runtime.md)

### Lot 6: Compute backend parity

- [ ] Restore the `GPUComputer.calculate()` mental model in the new runtime.
- [ ] Keep the validation path for characterization.
- [ ] Make WebGL2 and WebGPU re-enter at the same logical replay boundaries.
      They keep their own GPU buffer contracts (see Profile Independence And
      Per-Profile Contracts); only the stage boundary contract is shared.
- [ ] Keep shader/context initialization persistent.
- [ ] Validate that replay only refreshes uniforms and textures when possible.
- [x] Priority 1 (country): the `final-countries` GPU pass is in place for
      both WebGPU and WebGL2 and feeds the Babylon country meshes.
- [ ] Priority 2: extend the same persistent replay model to cones and curves
      (see Cone And Curve Resumption Plan, Lots C3 and C5).

## Code To Reuse For The Cone And Curve Pipelines

The migration branch at `/home/abdou/workspace/shriveling_world_migration` is
the primary source of reusable code for cones and curves. The original
`shriveling_world` branch is kept only as an algorithmic reference; its
Three.js plus `twgl.js` code is not copied.

Status legend: **REUSE** = reuse as-is; **ADAPT** = reuse with light
adaptation; **REF** = algorithmic reference only (reimplement); **HAVE** =
already present in the rebuild; **SKIP** = duplicate, do not bring over.

### Foundations (shared across stages)

Note: les colonnes et chemins marqués `CPU` ci-dessous sont des traces de
migration historiques. Le runtime actif n'utilise plus ces chemins CPU; ils
restent listés pour documenter les étapes d'adaptation ou de suppression.

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| `domain/precompute/types.ts` | shared | ADAPT | merge with rebuild `types.ts` |
| `compute/core/types.ts` | shared | ADAPT | extend rebuild core types with the stage boundary contract |
| `compute/shared/compute.ts` | shared | REUSE | replace rebuild stub |
| `compute/shared/validation.ts` | shared | REUSE | CPU<->GPU buffer comparison |
| `compute/shared/final-cone-restriction.ts` | shared | REUSE | encode/decode the four restriction modes |
| `compute/runtime/double-buffer.ts` | WGPU+WGL2 | ADAPT | replace rebuild stub |
| `compute/runtime/worker-runtime.ts` | CPU | ADAPT | needs `compute/cpu/cone.ts` |
| `compute/gpu/contracts.ts` | shared | ADAPT | borrow the richer buffer descriptor only |
| `compute/gpu/webgpu-pass.ts`, `webgpu-buffer.ts` | WGPU | SKIP | covered by rebuild `gpu/runtime.ts` |
| `compute/webgl2/passes/shared/resource-helpers.ts` | WGL2 | SKIP | covered by rebuild `webgl2/pass-utils.ts` |
| `kernels/shared/math/{webgpu.wgsl,webgl2.glsl}` | shared | ADAPT | extend rebuild math (40 -> 88 lanes) |
| `kernels/shared/projection/*` | shared | HAVE | rebuild version is the reference |
| `kernels/shared/ray-intersect-triangle/*` | shared | REUSE | absent from rebuild |
| `domain/geojson/boundary-raycast.ts` | CPU | ADAPT | needs `shared/spherical` plus `shared/vector3` |
| `shared/math/projections.ts` (`projectEcefPoint`) | shared | ADAPT | rebuild has only `projectFlatVertices` |

### Stage 1-2: static-town, dynamic-town

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| `compute/backends/static-town-runtime.ts` | GPU | HAVE | static-town production runtime is GPU-only; keep the test oracle separate |
| `domain/precompute/cpu/overlap-cpu.ts` | CPU | REUSE | sector-balanced neighbor selection |
| `domain/precompute/dynamic-town.ts` | CPU | ADAPT | fix min-alpha and Road bound |
| `kernels/city-ned2ecef/webgpu.wgsl` | WGPU | REUSE | |
| `kernels/city-ned2ecef/webgl2.vert` | WGL2 | ADAPT | body is a skeleton, complete `main` |

### Stage 3: raw-cones

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| raw-cone CPU module | CPU | REMOVED | deleted in W4/W5 |
| `kernels/raw-cone-alphas/webgpu.wgsl` | WGPU | REUSE | needs extended `shared/math` |
| `kernels/raw-cone-alphas/webgl2.vert` | WGL2 | ADAPT | strip the `#version` directive |

### Stage 4: cone-intersections (ciseled cones)

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| `domain/precompute/cpu/cone-intersection-constants.ts` | shared | REUSE | |
| `domain/precompute/cpu/cone-intersection-support.ts` | CPU | REUSE | Moeller-Trumbore double-sided |
| `domain/precompute/cpu/cone-intersection-validation.ts` | shared | REUSE | |
| `domain/precompute/cpu/cone-intersection-traversal.ts` | CPU | REUSE | alpha-aware face ordering |
| cone-intersection validation path | validation path | REMOVED | deleted in W5 |
| `domain/precompute/cpu/cone-intersection-symmetric.ts` | CPU | REUSE | |
| `domain/precompute/cpu/cone-intersection-alpha-aware.ts` | CPU | REUSE | |
| `domain/precompute/cpu/cone-intersection-block-pruned.ts` | CPU | REUSE | recommended production strategy |
| `compute/cpu/cone.ts` | CPU | REMOVED | deleted in W4 |
| `kernels/ciseled-cones/webgpu.wgsl` | WGPU | REUSE | needs `shared/math` plus `shared/ray-intersect-triangle` |
| `kernels/ciseled-cones/webgl2.vert` | WGL2 | REUSE | |

### Stage 5: final-cones

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| `domain/precompute/cpu/final-cone-cpu.ts` | CPU | ADAPT | replace rebuild placeholder |
| `kernels/final-cones/webgpu.wgsl` | WGPU | ADAPT | align projection call with rebuild |
| `kernels/final-cones/webgl2.vert` | WGL2 | ADAPT | align projection call with rebuild |

### Stage 6: final-curves

| Source (migration `src/lib/...`) | Lanes | Status | Note |
|---|---|---|---|
| `domain/precompute/cpu/curve-cpu.ts` | CPU | REUSE | control points plus Bezier plus OM' height |
| `domain/precompute/cpu/final-curve-cpu.ts` | CPU | REUSE | sample then project |
| `kernels/curve-geometry/webgpu.wgsl` | WGPU | ADAPT | align projection call with rebuild |
| `kernels/curve-geometry/webgl2.vert` | WGL2 | ADAPT | align projection call with rebuild |

Decision log:
- Preferred path: solution 3, meaning a hybrid inversion for curve controls. Start from the closed-form height law, then refine numerically until the Bézier length matches the scientific target.
- Fallback path: solution 2, meaning keep the closed-form height law from `master` if the numerical inversion is too slow or unstable.
- Keep the yearly curve prerequisite cache separate from the final `final-curves` replay. The cache stores the minimal annual scientific payload needed to rebuild the controls, not the final mesh vertices.
- Dataset changes invalidate all yearly caches and rebuild them from zero.
- Reduction strategy: keep the annual scanner shared, then run GPU reducers for cones and curves as soon as possible by refactoring the existing raw-cones and curve paths instead of reimplementing them.
- Cache behavior: if the requested year is missing, prioritize that year, queue the user-visible wait state, build the requested annual cache first, then continue filling the remaining years in the background.

Annual cache contract:
- Annual cone cache entry: `rawConeRimEcef: Float32Array` only.
- Annual curve cache entry: `curveControlPointsEcef: Float32Array` only.
- The year is carried by the `Map<number, ...>` key and is not duplicated in the cache entry.
- `datasetKey` is not stored in the annual cache entry because a dataset change invalidates the whole cache.

Implementation order:
1. Shared annual scan returns neutral transport-edge records with origin, destination, terrestrial/air flag, mode speed, and alpha.
2. GPU cone reducer consumes the shared records, reuses the raw-cones path, and emits `rawConeRimEcef`.
3. GPU curve reducer consumes the shared records, derives `theta` from the static sparse pairwise geometry, solves the hybrid height inversion, and emits `curveControlPointsEcef`.
4. The cache manager behaves like `rawConesCache`: missing year is prioritized, the caller waits, and the other years are filled in background.
5. `final-cones` and `final-curves` only consume the annual GPU-ready buffers; they do not recompute the annual scientific reduction.

### GPU passes and backends

Each migration pass follows the same `index.ts` plus `buffers.ts` pattern. The
shader logic and binding layout are reusable; the TypeScript glue must be
rewritten on top of the rebuild `gpu/runtime.ts` (WebGPU) and
`webgl2/pass-utils.ts` (WebGL2) helpers. Do not port the migration GPU helper
layer.

| Source (migration `src/lib/compute/...`) | Status |
|---|---|
| `webgpu/passes/{city-ned2ecef,raw-cone-alphas,ciseled-cones,final-cones,curve-geometry}/` | ADAPT |
| `webgl2/passes/{city-ned2ecef,raw-cone-alphas,ciseled-cones,final-cones,curve-geometry}/` | ADAPT |
| `webgpu/cone.ts`, `webgl2/cone.ts` | ADAPT |
| `webgpu/backend.ts`, `webgl2/backend.ts` | ADAPT (respect the persistence rule, see Lot 6) |
| `webgpu/warming.ts` | REUSE |

### Babylon adapters and replay

| Source (migration `src/lib/...`) | Status | Note |
|---|---|---|
| `application/app/cone-meshes.ts` | ADAPT | cone mesh controller |
| `application/app/business-layers.ts` | ADAPT | curve and border polylines |
| `application/replay.ts` | ADAPT | merge with the existing rebuild replay |
| `application/runtime.ts` | HAVE | rebuild version is richer |
| `testing/ray-range-heuristics.ts` | REUSE | reasoning harness for ciseled cones |

### Original branch (algorithmic reference only, do not copy)

Read for understanding when a kernel needs clarification.

| Source (original `src/...`) | Use |
|---|---|
| `application/cone/mesherEngine.ts` | the four-stage cone sequence contract |
| `application/cone/shaders/{rawCones,ciseledCones,finalCones,displayedCones}.frag` | GLSL contract for each stage |
| `application/cone/curveMeshShader.ts` | OM' height derivation note |
| `application/common/gpuComputer.ts` | the `calculate()` persistence model |
| `routes/test/{coneTestGenerator,rayRangeHeuristics}.ts` | superseded by migration `testing/ray-range-heuristics.ts` |

## Cone And Curve Resumption Plan

The country pipeline is mature. The remaining work is the cone pipeline, then
the curve pipeline, each delivered as a visible vertical slice before any
profile parity is required.

The guiding rule is reactivity: a visible Babylon object must appear as soon
as a stage boundary has output, and a local interaction must re-enter at the
shallowest stage that can produce it. Profile parity is a finishing step, not
a prerequisite for visibility.

### Lot 0: Hygiene and re-baseline (blocking)

- [x] Remove the phantom worker input from `vite.config.js`.
- [x] Remove the broken dataset scripts (`dataset-files.ts`,
      `characterize-datasets.ts`, `create-reduced-dataset-fixtures.ts`).
- [x] Align the year e2e selector with `AppYearRail.svelte`: the rail exposes a
      `data-testid="year-slider"` range input, driven by index.
- [x] Expose `data-testid="profile-{key}"` and `aria-pressed` on the launch
      panel profile buttons.
- [x] Make the dataset summary modal dismissal deterministic in e2e (wait for
      visible, then close) instead of the racy `count()` check; the modal always
      opens in the `loadSelectedDataset` finally block.
- [x] Extend `signatureFromFloat32Array` to sample head and tail so extrusion
      changes (which only move the extruded, trailing vertices) are reflected in
      `data-country-buffer-signature`.
- [x] Delete `shader_tmp.wgsl` (removed — obsolete draft).
- [x] Green `validate`, `test`, and `test:e2e` (brave profile is green; the
      broken dataset scripts above still block full green).

### Lot P: Country finalization persistence

The country pipeline is functionally complete but its GPU passes are not
persistent: every projection or extrusion replay recompiles the shader,
reallocates the input and output buffers and textures, rebuilds the static
vertex payload, and tears everything down after the pass. The measured cost is
 ~3300 ms (WebGL2) and ~3955 ms (WebGPU) per projection change, versus 8 ms for
 the validation path. This is the dominant fluidity blocker on the country path.

Apply the `GPUComputer.calculate()` persistence model to the country
finalization, with one context object per profile. A dataset change resets the
whole runtime, so the context is not keyed by dataset; it is a single live slot
invalidated when the geometry signature changes.

- [x] Split each GPU pass into `prepare*Context` (allocate static resources
      once: shader, pipeline or program, static input buffer or texture,
      output buffer or texture, uniform buffer or locations, bind group or
      framebuffer) and `run*Pass` (rewrite uniforms in place, re-dispatch,
      readback).
- [x] Keep the static country vertex payload uploaded once per dataset.
- [x] Rewrite only the uniform block on projection and extrusion changes.
- [x] Remove the WebGL2 `gl.finish()` pipeline stall from the hot path.
- [x] Hold the active context in a single runtime slot; dispose and rebuild
      when the profile, the device or GL context, or the geometry signature
      changes; dispose on unmount.
- [x] Cache invariant triangle indices and UVs at preparation time; do not
      re-flatten them on every replay.
- [x] Acceptance: country finalization drops from seconds to single-digit
      milliseconds. Measured in-browser on `World_1M` (8766 vertices) under
      swiftshader: WebGPU ~6 ms warm (cold ~89 ms), WebGL2 ~12 ms warm
      (cold ~150 ms), CPU ~2 ms warm. The country e2e chain (projection and
      extrusion replay) is green. The full UI `projection-replay` benchmark
      figure is pending the cones/curves pipelines, which make its
      `year-replay` step meaningful.

### Lot P2: Country GPU-to-mesh bypass — superseded by Lot R

> Superseded. Lot P2 assumed the compute output buffer could be bound directly
> on Babylon meshes. Analysis showed Babylon renders in WebGL while compute runs
> on a separate WebGPU device / WebGL2 context, so no GPU resource is sharable
> and the readback is the only compute→Babylon bridge today. Lot R replaces this
> lot with the proper architecture (engine-per-profile, compute hosted on the
> renderer engine). See [`docs/lots/lot-r-specification.md`](../lots/lot-r-specification.md).

### Lot R: Compute-render unification via the Babylon engine

Unify compute and render on one Babylon engine per profile so the compute
output binds directly on the meshes (no readback), and mutualize the GPU
boilerplate into a local per-profile `ComputeBackend`. Prerequisite for the
cone GPU passes (Lot C5); the country path (Lot P) is the first validation
client. Full specification: [`docs/lots/lot-r-specification.md`](../lots/lot-r-specification.md).

Decisions (locked):

- engine-per-profile: `webgpu`→`WebGPUEngine` + `ComputeShader` + `StorageBuffer`
  bound directly; `webgl2`→`WebGL Engine` + transform-feedback on the engine GL
      context; `cpu`→reference readback;
- engines persist in a registry (compiled pipelines survive switches); a single
  engine renders; the non-default engine is pre-warmed in `requestIdleCallback`
  (pipelines only, on `OffscreenCanvas`);
- profile switch resets the GPU-compute outputs (boundary raycast → final,
  including the 2bis ciseled-rim cache) and the meshes, keeps the CPU prefix
  (ingestion + `prepared-dataset` + geojson triangulation), and recomputes on
  the target warm engine (option X: recompute, no CPU cache);
- `WebGPU = ComputeShader only` (no readback fallback); WebGL2 TF is done in
  this lot, after WebGPU validation.

Sub-lots:

- [x] **R0** Capability probe + engine factory (profile→engine) + persistent
      engine registry + idle warm-up of the second engine (`OffscreenCanvas`) +
      `ComputeBackend` interface.
- [x] **R1** `WebGpuBackend` (`ComputeShader` + `StorageBuffer`) + `BindableBuffer`
      contract; prove a computed buffer bound directly on a mesh.
- [x] **R2** Retire the separate compute contexts (`ensureComputeWebGl2Context`,
      `computeCanvas`, standalone `ensureWebGpuDevice`); compute hosted by the
      renderer engine.
- [x] **R3** Viewport lifecycle refactor: persistent engines, switch = reset
      compute-GPU + meshes + recompute on the target engine; validate country
      materials and `DynamicTexture` under `WebGPUEngine`.
- [x] **R4** Country path as first client: `final-countries` via `ComputeShader`
      → `StorageBuffer` bound directly; parity vs validation path; remove the webgpu
      readback.
- [x] **R5** `WebGl2ComputeBackend`: raw transform-feedback on the engine GL
      context; `final-countries` pass rewritten to use TF instead of
      render-to-texture; native `BindableBuffer` returned (no readback).
- [x] **R6** Tests and parity: webgpu-direct vs validation path (zero missed
      vertex); webgl2-direct vs validation path (zero missed vertex); app-level
      WebGL2 country e2e; global `countryReplayCount` for native buffer paths.

### Lot C1: Reference path cône + cache impératif + benchmark

 Port the full validation path, add imperative annual intersection cache, and
benchmark the four intersection algorithms.

- [ ] Port the remaining historical modules from the migration branch:
      raw-cone helpers, cone-intersection helpers, boundary-raycast,
      final-cone, and the old stage dispatcher.
- [ ] Extend `kernels/shared/math` (WGSL + GLSL) from 40 to 88 lanes.
- [ ] Create `kernels/shared/ray-intersect-triangle/` (WGSL + GLSL,
      Moeller-Trumbore double-sided).
- [ ] Extend `compute/shared/final-cone-restriction.ts` with
      `encodeFinalConeRestrictionMode` / `decodeFinalConeRestrictionMode`
      (integer 0-3: raw, cones-only, country-only, country-and-cones).
- [ ] Add `ConeShape`, `RawConePrecomputeOptions`, `RawConePrecompute`,
      `ConeAlphaSampleBuffers`, `ConeIntersectionStaticInput`,
      `SymmetricConeIntersectionStaticInput`,
	      `ConeIntersectionReferencePrecompute`, `FinalConePrecompute`,
      `AlphaAwareConeIntersectionOptions`,
      `AlphaAwareBlockPrunedConeIntersectionOptions`,
      `SymmetricConeIntersectionPrecompute`,
      `AlphaAwareConeIntersectionPrecompute`,
      `AlphaAwareBlockPrunedConeIntersectionPrecompute`, `CityInvariantBuffers`,
      `CityPairInvariantBuffers`, `OverlapCandidateBuffers` to types.
- [ ] Create `pipeline/cone/imperative-cache.ts` — annual intersection cache
      (stratégie 1 : impératif, pour tests).
- [ ] Unit tests CPU (parité référence vs 3 autres algorithmes) pour 1°, 15°, 30°.
- [ ] Benchmark des 4 algorithmes d'intersection : précision (distance max vs
      référence) + vitesse, pour 1°, 15°, 30° de précision angulaire.
- [ ] Acceptance : `Float32Array` de cônes produit sur le dataset réduit.

### Lot C2: Adaptateur Babylon cône + IHM

Port the Babylon cone adapter and the dedicated store. Livré « hors ligne »
(sans données GPU, adaptateur prêt à recevoir des données).

- [ ] Port `application/app/cone-meshes.ts` : `ConeMeshController` avec
      `ThinInstance` (1 mesh shared + N matrices de transformation).
- [ ] Store Svelte séparé `coneSettings` : `angularPrecision`, `coneVisible`,
      `restrictionMode`.
- [ ] Toggle cônes dans le viewport (actif par défaut).
- [ ] Menu général IHM — refonte cohérence (à spécifier avec maquette).
- [ ] Paramètre `angularPrecision` : changement → replay depuis l'étape 2.
      Valeurs typiques : 1°, 5°, 15°, 30°.
- [ ] `mesh.isPickable = true` — sélection par clic (instance identifiée).
- [ ] Export glTF individuel (instance cliquée) et collectif (tous les cônes).
- [ ] Tests e2e : cônes visibles sur dataset réduit (hors ligne, sans GPU,
      données simulées en attendant C3).
- [ ] Acceptance : `ConeMeshController` instancié dans le viewport, mesh créés.

### Lot C3: GPU, cache lazy et replay

GPU passes (WebGPU + WebGL2), lazy annual cache orchestrator, and full replay
wiring.

- [ ] Passes GPU WebGPU autonomes :
      `passes/raw/webgpu.ts`, `passes/ciseled/webgpu.ts`,
      `passes/final/webgpu.ts` — fonctions stateless.
- [ ] Passes GPU WebGL2 autonomes :
      `passes/raw/webgl2.ts`, `passes/ciseled/webgl2.ts`,
      `passes/final/webgl2.ts` — fonctions stateless.
- [ ] Kernels WGSL : `kernels/raw/webgpu.wgsl`, `kernels/ciseled/webgpu.wgsl`,
      `kernels/final/webgpu.wgsl`.
- [ ] Kernels GLSL : `kernels/raw/webgl2.vert`, `kernels/ciseled/webgl2.vert`,
      `kernels/final/webgl2.vert`.
- [ ] Orchestrateur pipeline cône : `pipeline/cone/pipeline.ts`.
- [ ] Cache lazy (stratégie 2) : `pipeline/cone/lazy-cache.ts` — orchestrateur
      dédié (pas `WarmingOrchestrator` réservé aux pays).
- [ ] Lazy cache strategy : année courante immédiate, années adjacentes en
      `requestIdleCallback` ; année manquante → blocage jusqu'à disponibilité.
- [ ] Parité GPU vs chemin de référence (tests e2e Playwright, tolérance < 0.001).
- [ ] Replay complet :
      - Dataset change → étape 2 (static-town + dynamic-town)
      - Année change → étape 2bis (raw + ciseled, cache hit → instant, miss → attendre)
      - Projection / restriction change → étape 3 (raw + final)
- [ ] Acceptance : cônes GPU identiques au chemin de référence sur dataset réduit,
      pour les 2 profils runtime (WebGL2, WebGPU).

### Lot V1: Curve pipeline

The curve branch shares static-town and dynamic-town with cones. It diverges
at `final-curves` and `curve-geometry`.

- [ ] Port `curve-cpu` and `final-curve-cpu`.
- [ ] Port `kernels/curve-geometry` (WGSL plus GLSL), aligning the projection
      call with the rebuild.
- [ ] Port `application/app/business-layers.ts`.
- [ ] Replay boundaries: dataset full chain; year and projection re-enter at
      `final-curves`; visibility toggle is Babylon-only.
- [ ] Acceptance: curves visible in `app`; the visibility toggle does not
      trigger compute.

### Lot Q: Characterization and conformance

- [ ] Write `tests/characterization/backend-parity.test.ts` (currently a
      placeholder) on the small 30-city fixture and on `World_1M`.
- [ ] Write `tests/conformance/cpu-gpu/` parity checks: zero missed
      intersections versus the validation path.
- [ ] Use the existing benchmark as a non-regression gate for
      fluidity on year and projection changes.

### Reentry point

Start at Lot 0, then Lot C1 → C2 → C3. The first visible milestone is the
cone Babylon adapter ready to receive data (end of Lot C2, données simulées).
Lot C3 makes the GPU path live with replay, lazy cache, and profile parity.

### Lot 7: E2E and characterization

- [ ] Add a bundled-fixture e2e scenario for `app`.
- [ ] Verify Babylon mesh generation after explicit dataset load.
- [ ] Verify year replay without full reload.
- [ ] Verify projection replay without full reload.
- [ ] Add backend-specific checks for WebGL2 and WebGPU.
- [ ] Keep validation fixtures small enough to remain fast and deterministic.
- [ ] Run tests at the end of every technical lot before moving to the next one.
- [ ] Introduce Playwright e2e as soon as the first visible `app` shell exists.
- [ ] Use Playwright to stress year and projection changes early, not only at the end.
- [ ] Treat any loss of fluidity on year/projection changes as a blocker for the lot in progress.

### Lot 8: Documentation and acceptance

- [ ] Keep the migration branch as the source of truth for the contracts.
- [ ] Document any deviation from the historical `master` behavior.
- [ ] Update the runtime docs when a replay boundary changes.
- [ ] Document the canonical country texture synthesis and the extrusion limit
      constant so the app, workspace, and future Rust port share the same
      country contract.
- [ ] Reject feature additions that do not improve fluidity.
- [ ] Mark a lot complete only when the code and documentation match.
- [ ] Keep test evidence aligned with each lot so the documentation reflects what was actually validated.

### Lot 9: Reuse from the migration branch

- [ ] Reuse the kernel code and the stage boundary contracts stabilized in
      the migration branch. The shared GPU buffer contract layer is not reused
      verbatim (see Profile Independence And Per-Profile Contracts); each
      profile keeps its own GPU contracts.
- [ ] Reuse the replay matrix and stage boundary rules already documented there.
- [ ] Reuse the Babylon adapter decisions that proved stable in the migration branch.
- [ ] Reuse the bundled-fixture e2e approach and fixture strategy from the migration branch.
- [ ] Reuse the validation behavior and the existing characterization logic.
- [ ] Reuse only the code that improves fluidity or reduces ambiguity; do not copy over orchestration patterns that made the previous branch heavier.
- [ ] Keep `/home/abdou/workspace/shriveling_world_migration` as the source of truth for these reusable elements.

#### Reuse order

1. App shell and runtime glue.
- `src/lib/application/runtime.ts`
- `src/lib/application/replay.ts`
- `src/lib/application/app/compute.ts`
- `src/lib/application/app/testing.ts`
- `src/routes/app/+page.svelte`

2. Babylon adapters and scene controller.
- `src/lib/application/app/scene.ts`
- `src/lib/application/app/city-markers.ts`
- `src/lib/application/app/country-meshes.ts`
- `src/lib/application/app/cone-meshes.ts`
- `src/lib/application/app/business-layers.ts`
- `src/lib/components/app/AppViewport.svelte`
- `src/lib/components/app/AppControlPanel.svelte`
- `src/lib/components/app/AppProjectionRail.svelte`
- `src/lib/components/app/AppYearRail.svelte`
- `src/lib/components/app/AppModuleDock.svelte`
- `src/lib/components/app/AppLoadingModal.svelte`
- `src/lib/components/app/AppMeasurementViewport.svelte`

3. Compute runtime and replay scaffolding.
- `src/lib/compute/core/types.ts`
- `src/lib/compute/core/session.ts`
- `src/lib/compute/core/orchestrator.ts`
- `src/lib/compute/core/annual-cache.ts`
- `src/lib/compute/shared/compute.ts`
- `src/lib/compute/shared/projection-uniforms.ts`
- `src/lib/compute/webgl2/backend.ts`
- `src/lib/compute/webgl2/boundary.ts`
- `src/lib/compute/webgpu/backend.ts`
- `src/lib/compute/webgpu/boundary.ts`
- `src/lib/compute/webgpu/warming.ts`

4. Final-stage contracts and adapters.
- `src/lib/compute/webgl2/passes/final-cones/index.ts`
- `src/lib/compute/webgl2/passes/final-countries/index.ts`
- `src/lib/compute/webgl2/passes/curve-geometry/index.ts`
- `src/lib/compute/webgpu/passes/final-cones/index.ts`
- `src/lib/compute/webgpu/passes/final-countries/index.ts`
- `src/lib/compute/webgpu/passes/curve-geometry/index.ts`
- `src/lib/compute/kernels/shared/projection/*`
- `src/lib/compute/kernels/shared/math/*`

5. Documentation and characterization.
- `docs/runtime/browser-gpu-runtime-stage-matrix.md`
- `docs/runtime/dataset-change-to-render-runtime.md`
- `docs/runtime/dataflow-dataset-to-render.md`
- `docs/domain/final-countries-contract.md`
- `docs/runtime/browser-gpu-runtime-notes.md`
- `tests/e2e/app.spec.ts`
- `tests/integration/event-driven-replay.test.ts`
- `tests/integration/webgl2-backend.test.ts`
- `tests/integration/webgpu-backend-caching.test.ts`

### First implementation sequence

1. Restore the route skeleton.
- `src/routes/app/+page.svelte`
- `src/lib/application/runtime.ts`
- `src/lib/application/replay.ts`

2. Restore the runtime request layer.
- `src/lib/application/app/compute.ts`
- `src/lib/application/app/testing.ts`

3. Restore the first visible shell components.
- `src/lib/components/app/AppViewport.svelte`
- `src/lib/components/app/AppLoadingModal.svelte`
- `src/lib/components/app/AppModuleDock.svelte`
- `src/lib/components/app/AppYearRail.svelte`

4. Restore the dataset and projection controls.
- `src/lib/components/app/AppControlPanel.svelte`
- `src/lib/components/app/AppProjectionRail.svelte`
- `src/lib/components/app/AppMeasurementViewport.svelte`

5. Restore the Babylon scene and its first adapters.
- `src/lib/application/app/scene.ts`
- `src/lib/application/app/city-markers.ts`
- `src/lib/application/app/country-meshes.ts`
- `src/lib/application/app/cone-meshes.ts`
- `src/lib/application/app/business-layers.ts`

6. Restore the compute contracts and runtime scaffolding.
- `src/lib/compute/core/types.ts`
- `src/lib/compute/core/session.ts`
- `src/lib/compute/core/orchestrator.ts`
- `src/lib/compute/core/annual-cache.ts`
- `src/lib/compute/shared/compute.ts`
- `src/lib/compute/shared/projection-uniforms.ts`

7. Restore the backend dispatchers.
- `src/lib/compute/webgl2/backend.ts`
- `src/lib/compute/webgl2/boundary.ts`
- `src/lib/compute/webgpu/backend.ts`
- `src/lib/compute/webgpu/boundary.ts`
- `src/lib/compute/webgpu/warming.ts`

8. Restore the final-stage passes.
- `src/lib/compute/webgl2/passes/final-cones/index.ts`
- `src/lib/compute/webgl2/passes/final-countries/index.ts`
- `src/lib/compute/webgl2/passes/curve-geometry/index.ts`
- `src/lib/compute/webgpu/passes/final-cones/index.ts`
- `src/lib/compute/webgpu/passes/final-countries/index.ts`
- `src/lib/compute/webgpu/passes/curve-geometry/index.ts`

9. Restore the docs and tests that validate the rebuilt flow.
- `docs/runtime/browser-gpu-runtime-stage-matrix.md`
- `docs/runtime/dataset-change-to-render-runtime.md`
- `docs/runtime/dataflow-dataset-to-render.md`
- `docs/domain/final-countries-contract.md`
- `docs/runtime/browser-gpu-runtime-notes.md`
- `tests/e2e/app.spec.ts`
- `tests/integration/event-driven-replay.test.ts`
