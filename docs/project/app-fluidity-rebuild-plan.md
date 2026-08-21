# App Fluidity Rebuild Plan

## TL;DR

- One canonical project document, this file.
- This file is the only actionable ticket list; other docs should link back here.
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

The delivery order (cones before curves) was followed. Both pipelines are now
implemented in the runtime. Remaining work is in Next Tickets below.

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

Remaining work is tracked in Next Tickets below. The old checklists in Lots 5b,
6, C1-C3, V1, Q, 7, 8, and 9 below are kept as historical reference but are
superseded by Next Tickets.

## Next Tickets

1. P1 - Async replay hardening. ✅ Done — `ReplayCoordinator` intégré (`src/lib/compute/core/replay-coordinator.ts`), sérialisation des dispatchs, guards disposed/année dans `AppBabylonViewport.svelte`, `shell-controller.ts`, `curve-layer-controller.ts`, `pipeline.ts`. Reloads, changements d'année/projection et switches de profil sans erreurs `meshCount`/cache disposé ni pageerrors.
2. P1 - Parallel replay fan-out. ✅ Done — `syncViewport()`/`applyReplayBoundary()` dans `AppBabylonViewport.svelte` : refs par pipeline (`renderedCountryDatasetRef`, `renderedConeDatasetRef`, `renderedCurveDatasetRef`), fan-out `Promise.all` des branches indépendantes, `prepareDatasetContext` intégré à `syncViewport` pour un ordonnancement maîtrisé (pays séquentiel puis cônes+courbes parallèles). Cas mono-pipeline (extrusion, display, neighbor-limit) séquentiels.
3. P1 - Cone path cleanup and coverage. ✅ Done — `app-cone-pipeline.spec.ts` couvre dataset load, year replay, projection replay, angular precision, stability/neighbor limits, cached-year fast path; `app-cone-events.spec.ts` couvre les 4 modes de restriction via `__appEvents`; `final-cones-flow.md`, `cones-pipeline-specification.md` et `lot-t-cone-pipeline-rewrite.md` mis à jour.
4. P2 - Cone performance backlog. Scope: `src/lib/compute/backends/*cone*`, `src/lib/pipeline/cone/pipeline.ts`, benchmark docs and harnesses. Goal: pursue the next measurable throughput wins only. Acceptance: raw-cone readback, native buffer binding, scene prewarm, and timestamp-query measurement each have a recorded benchmark or a clearly rejected attempt with rationale.
   - ✅ **Native buffer binding** — benchmark intégré.
   - ✅ **Raw-cone readback** — production tout-natif.
   - ✅ **Scene prewarm** — compilations mises en cache.
   - ⚠️ **Timestamp-query measurement** — partiel : `WebGpuRawConeEngine` instrumenté (A1, bench Deno) ; harness Chromium (WebGL2) dépend de `EXT_disjoint_timer_query` (indisponible → `-1`) ; moteur Babylon WebGPU non instrumenté. Suite dans Lot AA (A1/A2).
   - ✅ **Correctif Bindings GPU** — mapping WGSL corrigé.
   - ✅ **Centralisation Manifestes GPU** — migration des bindings vers `src/lib/compute/gpu/manifests/`.
   - ✅ **Replay Hardening (Lot 1)** — Implémentation du `ReplayCoordinator` et sérialisation des dispatchs pour garantir l'intégrité des buffers GPU.
   - ✅ **Cache fusionné (B4)** — dispatch alpha+raw+intersections en un cache annualisé `vec4<f32>` (rim + tCone) sur WebGPU et WebGL2 ; alpha par liens triés + binary search.
   - ⏳ **A2 (WebGL2 fenceSync)** — fallback `SYNC_GPU_COMMANDS_COMPLETE` dans le harness (Lot AA).
   - ⛔ **B3 (cache bind groups WebGPU)** — **rejeté avec rationale** : le cache est déjà natif dans Babylon (`WebGPUComputeContext._bindGroups` reconstruits seulement si l'instance des objets liés change) ; notre backend rebinde des instances stables → 0 `createBindGroup` par frame et par année en production (Lot AA).
   - ⏳ **Purge legacy** — `setupRawConesCache`/`dispatchRawCones`/`dispatchConeIntersections` si non utilisés après B4 (Lot AA).
5. P2 - Doc convergence. ✅ Done — audit complet de `docs/` ; `improvement-paths.md` réécrit en rapport historique (tracks 1–7 livrés, références CPU purgées, validation gates alignées sur les benchmarks actuels) ; `todo-conformity-cartography.md` convergé (un seul écart documentaire : couverture e2e des erreurs de compilation/readback shader) ; `mapping-report.md` marqué historique avec gaps clos ; `lots/README.md` et `reports/README.md` alignés ; statuts/checklists des lots R, U, V, W, X, Z corrigés (tous clos).
6. P2 - GPU alpha chain (plan E0-E7). ✅ Terminé — étude CPU vs GPU documentée dans [`docs/project/gpu-alpha-chain-study.md`](gpu-alpha-chain-study.md). Les 4 kernels GPU (pairwise table, extraction-voisins, extraction-atlas, AlphaPrecomputeBatched) sont implémentés et testés. Le câblage dans le pipeline de production reste à faire (E0-E7). Décisions validées : chaîne GPU complète, soumission unique, cityMatrices supprimé, nommage `AlphaPrecomputeBatched`.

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

## Pairwise Table Memory Limit And Fallback

The GPU pairwise table (`PairwiseTable[origin × destination] = { azimuthBits: u16, distance: f32 }`, 8 bytes per pair) is bounded by a **256 MB budget** (user decision, 2026-08-14). With `n` cities, the full table in a single pass requires `8 × n²` bytes, so a single dispatch is possible only while `n ≤ ~5700`:

- **`8 × n² ≤ 256 MB`** → one dispatch, full table.
- **`8 × n² > 256 MB`** → **fallback by origin blocks**: split origins into blocks of `B = floor(256 MB / (8 × n))` cities; one dispatch per block (same kernel, table offsets per block); the extraction shaders (neighbors, alpha atlas) are unchanged since they read per-city rows. Cost: `ceil(n / B)` dispatches instead of one.
- **Extreme datasets (e.g. World_1M, n = 1M)** → even blocked, ~8 MB per origin-row and ~1M blocks is **impracticable**: last-resort fallback is the **CPU O(E) edge-driven build** (~2 ms once per dataset, outside the annual bottleneck), with the limit documented and the choice made explicit at dataset preparation.

The table is **destroyed after the extraction shaders run** (GPU memory released); only the atlas and the phase output persist in the dataset-scoped cache. The curves atlas study (theta = distanceRadians) may reuse the same table row data before destruction.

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

- [x] Recreate the minimal `app` route entry.
- [x] Keep `workspace` and other views out of the initial boot path.
- [x] Ensure no dataset is loaded automatically on route entry.
- [x] Add a clear empty state for the first screen.
- [x] Keep the initial UI free of decorative scene objects.

### Lot 2: Persistent runtime

- [x] Instantiate one compute runtime per eligible profile.
- [x] Warm the runtime as part of app startup.
- [x] Keep contexts, programs, textures, and buffers alive across interactions.
- [x] Avoid runtime recreation when only year or projection changes.
- [x] Preserve a stable backend selection contract.

### Lot 3: Replay rules

- [x] Formalize the event contract for dataset, year, projection mix, projection parameters, profile, and display toggles.
- [x] Make dataset load the only operation that can rebuild the full workspace snapshot.
- [x] Make year changes start from the annual cache.
- [x] Make projection changes replay only the final geometry chain.
- [x] Keep projection parameter edits local to the same replay chain.
- [x] Coalesce rapid UI changes into a single replay request.

### Lot 4: Annual caches and warm-up

- [x] Restore the annual cache as a first-class input for replay.
- [x] Keep annual cache entries year-keyed and radians-first inside the runtime;
      convert only at the UI boundary.
- [x] Make the cache a source of acceleration, not a blocking dependency.
- [x] Prewarm the annual data in the background after dataset load.
- [x] Make cache miss handling explicit and recoverable.
- [x] Keep the cache contract aligned with the documented stage matrix.

### Lot 5: Babylon adapters

- [x] Reintroduce city markers as the first visible adapter.
- [x] Reintroduce country meshes as a separate adapter family.
- [x] Reintroduce cones as a dedicated adapter family (see Cone And Curve
      Resumption Plan, Lot C2).
- [x] Reintroduce curves after the other geometry families are stable (see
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

### Lot 5b: Cone path — historical reference

The T delivery chain was delivered as planned. Remaining cone-path items
(replay rules, e2e coverage, parity cleanup) are tracked in Next Tickets 3 and 4.

#### Lot T Delivery Chain

| Lot | Input | Output | Statut |
|---|---|---|---|
| T1 | `preparedDataset.yearlyRoadAlphaRadians`, static town, country contours | `tPays` + annual alpha dictionary | ✅ Terminé |
| T2 | T1 | scalar `tCones` cache | ✅ Terminé |
| T3 | T1 + T2 + shared projection | final cone geometry + UVs | ✅ Terminé |
| T4 | T3 outputs | validation/WebGL2 conformity | ✅ Terminé |
| T5 | T1-T4 + legacy code | cleanup dead shaders/dispatch paths | ✅ Terminé (Next Ticket 3) |

### Lot 6: Compute backend parity — delivered

The `GPUComputer.calculate()` persistence model is the production runtime.
WebGL2, WebGPU, and the validation path re-enter at the same stage boundaries.
Shader/context initialization is persistent; replay only refreshes uniforms
and textures. Remaining parity/coverage items are in Next Tickets 3 and 4.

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

## Cone And Curve Resumption Plan — historical reference

The cone and curve pipelines are now implemented in the runtime. The old
detailed lots (C1, C2, C3, V1, Q) described an aspirational implementation
order that was followed in spirit but not literally. Remaining work is tracked
in Next Tickets 1-5 above.

### Lot 0: Hygiene (completed)

- [x] Remove the phantom worker input from `vite.config.js`.
- [x] Remove broken dataset scripts.
- [x] Align year e2e selector with `AppYearRail.svelte`.
- [x] Expose `data-testid="profile-{key}"` and `aria-pressed` on profile buttons.
- [x] Make dataset summary modal dismissal deterministic in e2e.
- [x] Extend `signatureFromFloat32Array` for extrusion changes.
- [x] Delete `shader_tmp.wgsl`.
- [x] Green `validate`, `test`, `test:e2e`.

### Lot P: Country finalization persistence (completed)

- [x] Persistent GPU passes per profile.
- [x] Country mesh creation is a dataset-lifetime operation.
- [x] Uniform-only replay for projection and extrusion changes.
- [x] Country e2e chain green.

### Lot R: Compute-render unification (completed)

See [`docs/lots/lot-r-specification.md`](../lots/lot-r-specification.md) for the
detailed sub-lots (R0-R6, all delivered).

### Lots C1-C3, V1, Q — Superseded by Next Tickets

The cone pipeline, curve pipeline, cache orchestrators, and replay wiring are
implemented in the runtime. The remaining cone/curve items (e2e coverage,
parity cleanup, benchmark consolidation) are in Next Tickets 3, 4, and 5.

### Lots 7-9 — Superseded by Next Tickets

- **Lot 7** (E2E / characterization): handled by Next Tickets 1, 2, 3.
- **Lot 8** (Documentation / acceptance): handled by Next Ticket 5.
- **Lot 9** (Reuse from migration branch): the migration branch is the reference.
  The reuse decisions documented below remain valid as a reference map.

---

## Debug Harness — Client/serveur

Système de test piloté par CLI pour diagnostiquer le pipeline GPU dans un vrai navigateur Brave, indépendant de l'app SvelteKit.

**Commandes** :
- `npm run debug:start` — build + serveur + ouvre Brave
- `npm run debug:cmd <action> [json]` — envoie commande
- `npm run debug:close` — ferme page + arrête serveur

**Architecture** : HTTP(:9222) sert la page + bundle IIFE + datasets. WS(:9223) route les commandes entre CLI et navigateur. Le serveur rejette les connexions stale via `SESSION_ID` injecté dans le HTML.

**Pipeline observé** : Le bundle embarque des wrappers instrumentés (`pipeline-entry.ts`) avec imports statiques de Babylon.js (pas de `dynamic import()`). Le fetch des datasets est proxy-vé vers le serveur HTTP local.

**Bug trouvé** : `ensureGpuPreparation()` dans `pipeline.ts` existait mais n'était jamais appelé depuis `executeRun()` → provoquait `Error: Fused-cones GPU engine not prepared`. Fixé.
