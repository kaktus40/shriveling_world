# Shriveling World — Detailed Specification (Numbered Requirements)

## 1. Purpose and status

This document is the detailed normative specification for the GPGPU-first rebuild. It refines the general specification with numbered requirements, full generator contracts, diagrams, acceptance criteria, and traceability.

This document is normative for implementation and tests. If a conflict exists, the general specification defines the model/scope intent and this document defines the detailed implementation contract; conflicts must be resolved by updating both documents coherently.

## 2. Conventions

- Requirement IDs: `REQ-<AREA>-<NNN>`.
- Areas: `SYS` (system), `CORE` (core API/boundary), `DATA` (dataset/validation), `ORCH` (orchestrator/DAG), `GEN` (generator contracts), `GPU` (runtime/memory/profile), `UI` (interaction/display), `TEST` (TDD/benchmarks).
- Priority: `MUST`, `SHOULD`, `MAY`.
- Acceptance: each requirement has an acceptance criterion and mapped tests/lots in Section 9.
- Coordinates/units: ECEF meters/radians/m/s unless stated.

## 3. System and boundary requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-SYS-001 | MUST | The system shall deliver full historical functional parity (dataset load, globe 3D, countries/cities/curves/cones/labels, year/projection changes, search/select/inspect, WebGPU+WebGL2, Babylon+Three). | End-to-end scenarios in Section 8 pass on supported profiles. |
| REQ-SYS-002 | MUST | The reusable core shall have no dependency on Vue, DOM, Babylon.js, or Three.js. | Core modules compile/test without renderer/UI imports; API usable in Node tests. |
| REQ-SYS-003 | MUST | Scientific calculations shall exist only in core/compute/geometry modules and never be duplicated in UI or scene adapters. | Code review + contract tests show adapters consume published outputs only. |
| REQ-SYS-004 | MUST | The application shall target < 100 ms from dirty input to coherent updated display when workload/profile permits; overruns shall be measured and reported. | Benchmark notebook records change-to-visible times. |
| REQ-SYS-005 | MUST | The project shall follow TDD: tests/spec updates precede or accompany implementation for each lot. | Lot checklist cannot be checked without tests and docs. |

## 4. Core API requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-CORE-001 | MUST | Core shall expose `createOrchestrator({ sceneContext, profile, mode, generators?, textures?, logger? })` and `dispose()`, supporting multiple independent orchestrator instances on the same web page (each with its own dataset and Babylon.js or Three.js renderer). Creation resets 3D scene objects, creates lights, and prepares shared textures (countries, cones, curves). | Integration test creates/disposes multiple independent sessions on one page without leaks or cross-talk. |
| REQ-CORE-002 | MUST | Core shall expose separate dataset loading API: `loadDataset({ geojson, csvFiles })` (accepting URLs or in-memory buffers) and `replaceDataset(source)` without recreating the GPU context or recompiling shaders. | Load/replace tests pass; old data cleared per rules while GPU context/pipelines remain warm. |
| REQ-CORE-003 | MUST | Core shall expose state/parameter APIs: `getPublishedState()`, `updateModelParams()`, `updateSceneParams()`, `setActiveYear()`, `setProjection()`. | Unit/integration tests verify validation and published state updates. |
| REQ-CORE-004 | MUST | Core shall expose interaction/query APIs: `selectCity()`, `focusCity()`, `searchCities()`, `getCityInspection()`. | UI/E2E tests verify behavior without scientific recompute. |
| REQ-CORE-005 | MUST | Core shall expose event subscription API with typed events (`dataset`, `runtime`, `replay`, `selection`, `query`, `error`). | Tests capture ordered events and payload shapes. |
| REQ-CORE-006 | MUST | Public API shall expose stable IDs and read-only getters/facades over compact prepared/indexed data; no mutable internal buffers or GPU handles are exposed for external mutation. No global in-memory runtime snapshot is created. | Type/API tests prevent mutable buffer exposure. |

## 5. Dataset and validation requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-DATA-001 | MUST | Loader shall parse and validate required CSVs (`cities.csv`: `cityCode`, `cityName`, `latitude`, `longitude`, optional `radius`; `transportModes.csv`: `name` with unique case-insensitive `road` terrestrial=1, `code`, `terrestrial`; `transportModeSpeeds.csv`: `year`, `transportModeCode`, `speedKPH`; `transportNetwork.csv`: `eYearBegin`, `eYearEnd` empty=open, `cityCodeOri`, `cityCodeDes`, `transportModeCode`) and optional GeoJSON/enrichment CSVs (only constraint: `cityCode` column). | Fixture tests cover valid/invalid inputs and optional `radius`/enrichment schemas. |
| REQ-DATA-002 | MUST | Every CSV shall be inspected; structural errors shall report file, line, column, value. | Error fixtures assert exact diagnostics. |
| REQ-DATA-003 | MUST | No silent structural coercion or row dropping shall occur. | Tests confirm invalid structural rows fail validation. |
| REQ-DATA-004 | MUST | Ambiguous CSV dialect detection shall block load and require explicit configuration. | Ambiguous fixture prompts explicit config/error state. |
| REQ-DATA-005 | MUST | `cityCode` shall be unique integer; references from network/enrichment shall resolve to known cities. | Duplicate/missing reference tests fail with diagnostics. |
| REQ-DATA-006 | MUST | Prepared data shall be deterministic: cities sorted by `cityCode`, radians/m/s normalized, dense indices assigned. | Same input produces byte-equivalent prepared outputs. |
| REQ-DATA-007 | MUST | Yearly speed series equation shall follow historical rule (linear interpolation, first-value hold before first point, linear extrapolation from last two points, constant for single point). | Unit tests match reference cases. |
| REQ-DATA-008 | MUST | Dataset loading shall keep previous published scene until structural validation succeeds; then clear old scene/resources before preparing new one. | Integration test verifies no mixed primitives and state transitions. |
| REQ-DATA-009 | MUST | Structural validation failure shall keep previous dataset/scene; post-validation preparation failure shall leave no partial new scene and publish explicit error. | Failure-path tests pass. |
| REQ-DATA-010 | MUST | Dataset loading shall not be cancellable. | API test rejects cancel; state machine has no cancel transition. |
| REQ-DATA-011 | MUST | Raw CSV text shall be released after successful preparation unless debug retention is explicitly enabled. | Memory/test hook confirms release. |

## 6. Orchestrator and replay requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-ORCH-001 | MUST | The orchestrator shall be created for one active compute profile (`webgpu` or `webgl2`); profile change requires a new orchestrator. | Integration test enforces recreate-on-profile-change. |
| REQ-ORCH-002 | MUST | Orchestrator shall load/validate manifests, perform bidirectional producer-output vs consumer-input format/storage cross-checks, build dependency DAG, and reject invalid graphs. | DAG validation tests catch cycles, missing inputs, and producer/consumer format/storage mismatches. |
| REQ-ORCH-003 | MUST | Inputs/outputs shall be named resources with declared scope/lifetime/location; generators exchange data via orchestrator-managed handles/references. | Contract tests verify resource resolution/bindings. |
| REQ-ORCH-004 | MUST | A change shall mark dependent resources dirty; replay shall execute only the minimal dirty subgraph in topological order. | Replay tests assert minimal executed generator set. |
| REQ-ORCH-005 | MUST | Model/scene parameter changes shall coalesce for 10 frames; latest value wins. | Timing test coalesces rapid changes into one replay. |
| REQ-ORCH-006 | MUST | Query/filter/search shall run in a separate worker with 250 ms debounce; latest request wins. | Worker tests verify stale-result suppression. |
| REQ-ORCH-007 | MUST | Replay outputs shall be published atomically after successful completion; no partial published state. | Failure-in-middle test keeps previous published outputs. |
| REQ-ORCH-008 | MUST | No heavy memory snapshot copy shall be used for UI consistency; published references/handles are switched atomically. | Design review + memory tests show no full-state duplication. |
| REQ-ORCH-009 | MUST | Selection/focus/hover/visibility/camera changes shall not trigger scientific replay. | Interaction tests assert zero generator replay. |
| REQ-ORCH-010 | MUST | On `ShrivelingCore`/session creation, the core shall discover every generator folder under the compute generator root, read its `manifest.json`, validate it, and build the dependency DAG before any replay. | Discovery tests load `manifest.json` from fixture folders; missing/invalid manifests or cycles fail creation with `MANIFEST_INVALID` and no partial session. |
| REQ-ORCH-011 | MUST | After DAG validation, the core shall instantiate generators and call `init(context)` in deterministic DAG topological order (lexicographic ID tie-break) before any `run()`; an `init` failure shall dispose already-initialized generators in reverse order and fail creation. | Init-order test records `init` calls matching DAG order; failure test records reverse `dispose` calls and no session. |
| REQ-ORCH-012 | MUST | Execution modes shall enforce graph/runtime rules: `production` loads all `generators/` and verifies full source-to-sink coverage (all dataset inputs consumed, country/cone/curve vertices+indices+UVs produced); `test`/`debug` accept an explicit generator list (folder or relative URL), verify no isolated generator when > 2, return processing time excluding readback, and `debug` emits step-by-step logs via `logger` (default `console.log`). | Mode tests verify source-to-sink check, relative-URL loading, isolated-generator rejection, readback-excluded timing, and debug logging. |
| REQ-ORCH-013 | MUST | When multiple generators produce the same resource, manifests shall declare a radio-style `variantGroup` (`group`, `discriminant`, `label`, `default?`). Orchestrator shall expose `getVariantGroups()` and `selectVariant(group, generatorId)` with one active generator per group at all times; non-selected generators are skipped on replay unless they produce a secondary output required by an active dirty consumer (without overwriting the discriminated resource). | Contract/DAG/replay tests verify variant discovery, `selectVariant` switching, secondary-output replay, and `MANIFEST_INVALID` on ungrouped duplicates or mismatched contracts. |

## 7. GPU/runtime/memory requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-GPU-001 | MUST | Runtime shall support `webgpu` and `webgl2` profiles with same manifest contracts. | Both profiles pass parity/contract tests. |
| REQ-GPU-002 | MUST | Production mode shall not read back GPU results for rendering data. | Instrumentation/assertions confirm no production readback path. |
| REQ-GPU-003 | MUST | Test/debug modes may read back data for parity/diagnostics/benchmarks. | Test mode exposes readback hooks. |
| REQ-GPU-004 | MUST | Zero-copy GPU-to-renderer sharing shall be tested per renderer/profile; if unsupported, a documented fallback is allowed without changing contracts. | Capability matrix + fallback tests. |
| REQ-GPU-005 | MUST | Runtime shall keep dataset invariants and current annual payload; it shall not require retaining all years' payloads. | Memory budget tests/benchmarks. |
| REQ-GPU-006 | MUST | Dataset-specific resources shall be released on replacement/dispose; ephemeral resources released after consumer completion. | Lifecycle tests show resource release. |
| REQ-GPU-007 | MUST | Resource location (CPU/GPU/shared) and ownership shall be explicit and enforced. | Manifest/runtime validation tests. |
| REQ-GPU-008 | MUST | A `gpuFramework` service shall exist per active orchestrator profile and shall own GPU context/device lifecycle, capability checks, shader/program/pipeline compilation and cache, resource allocation/binding helpers (returning a launch handle from binding manifests), and dispatch/submit for GPU generators. | Unit/integration tests verify creation, cache reuse, dispatch, and dispose per profile. |
| REQ-GPU-009 | MUST | `gpuFramework` shall expose timing/metrics (excluding readback time in `test` mode) and readback only in `test`/`debug` modes; it shall not expose production render-data readback. | Mode tests assert readback/timing hooks are gated and readback time is excluded from compute timing. |
| REQ-GPU-010 | MUST | `gpuFramework` shall be created by the orchestrator/session for the selected profile and destroyed on dispose or profile change (new orchestrator). | Profile-change test creates a new service/orchestrator and releases previous GPU resources. |
| REQ-GPU-011 | MUST | During subgraph replay, `executeReplaySubgraph` and `gpuFramework` shall partition dirty nodes into contiguous GPU islands (`planGpuIslands`), batch WebGPU passes into a shared `GPUCommandEncoder` (`beginGpuIsland`/`endGpuIsland`), keep `gpu -> gpu` internal outputs GPU-resident (`setGpuResource`/`getGpuResource`), and trigger CPU readback only at `gpu -> cpu` boundaries or published CPU/export sinks. | Unit/integration tests verify island partitioning, single command encoder per island, GPU-resident hand-off, and boundary-only readback. |

## 8. UI/visualization requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-UI-001 | MUST | UI shall provide explicit dataset/profile selection and explicit load action. | E2E test confirms no autoload and profile choice. |
| REQ-UI-002 | MUST | UI shall show loading phases and grouped diagnostics with file/line/column/value for structural errors, plus lenient-mode annulled/repaired warnings exportable as `.txt` (`formatValidationReportTxt`). | E2E fixtures + `.txt` report unit test. |
| REQ-UI-003 | MUST | UI shall display globe 3D (right-handed in both Babylon.js and Three.js) with countries/cities/curves/cones/labels in the historical palette (`0xffffff` background, `#ebdede` cones/countries, `#1000ff` curves, `#ef4444` cities), per-mode `modeColors`, directional+ambient lighting relief (`lightAmbient`, `lightIntensity`, `lightAzimuthDeg`), and geometry-barycenter orbit with optional `autoFitScreen` on projection changes. | Visual/manual + E2E assertions. |
| REQ-UI-004 | MUST | UI shall provide top year bar (bounded to `[firstYear, lastYear]`, `min = firstYear` not 0, with Play/Pause temporal animation at `1x`/`2x`/`5x` years/s), right transparent vertical projection bar, left hover-expanding tab drawer (`Cones & Borders` with `useConeTexture`, `coneColor`, `useSaddleTexture`, `saddleColor`, `saddleWidthKm`, `kSelectedNeighbor` default 36, `coneFacetCount` 12..360 default 180, `coneRestrictionMode` default `countries-and-cones`, `coneShapeMode` `road-only`/`deformed` (`Saddles from fast terrestrial modes`)/`fastest-terrestrial`, `countryExtrusion` 0..90% R, and `Navigation & Light` controls; `Layers & Arcs` with `SMax`/`SRoad`/`SpeedRatio: x ...`, `curvePointsPerCurve` 6..64 default 24, per-mode `modeCurveShapes` `smooth`/`broken`/`ignore`, `showTerrestrialArcs`, `arcThickness` 1..50 default 1 at 100 m radius step with endpoint spheres matching cylinder facets, `cameraMode` `orthographic` default vs `perspective`, `visibility.countries` default `false`), `YearBadge` (draggable/resizable semi-transparent year overlay), `AngleProtractor`, resizable `TimeSpaceScale`, and draggable `ArcsLegend` tools. | Control tests validate bounds and effects. |
| REQ-UI-005 | MUST | Hover shall show compact city info without camera move; click shall select and open inspection; camera focus shall be explicit. | E2E interaction tests. |
| REQ-UI-006 | MUST | Selection shall persist across year/projection/view changes and inspection values shall refresh for current year. | E2E state tests. |
| REQ-UI-007 | MUST | Query/search shall support text and typed filters, run asynchronously, and never publish stale results. | Worker/UI tests. |

## 9. Generator manifest schema (detailed)

### 9.1 Generator lifecycle contract

- Each generator exposes `init(context)`, `run()`, and `dispose()`.
- `init(context)` receives the orchestrator-provided context (manifest, resolved resource bindings/handles, active-profile runtime services such as `gpuFramework` for GPU generators, `mode`, and `logger` in `debug` mode) and prepares generator-local state. `init(context)` never computes or publishes outputs.
- `run()` takes no parameters and executes using the prepared local state plus manifest-declared bound resources.
- `dispose()` takes no parameters and releases generator-local resources.
- On `ShrivelingCore`/session creation, generator folder manifests are discovered and validated, the DAG is built, and `init(context)` is called for every generator in deterministic DAG topological order (lexicographic ID tie-break) before any `run()`. A failed `init(context)` disposes already-initialized generators in reverse order and fails creation.
- `dispose()` runs in reverse initialization order on session disposal.
- The orchestrator decides when to call `run()` based on DAG dirty state and coalescing rules.

### 9.2 gpuFramework service (profile runtime)

`gpuFramework` is the shared GPU runtime service for one orchestrator instance/profile. It is not a generator.

Responsibilities:

- own GPU backend context/device/queue (WebGPU) or GL/WebGL2 context + extensions/capabilities (WebGL2);
- validate capabilities/limits required by manifests (buffer sizes, storage/texture limits, timestamp support, float texture/renderability);
- compile and cache shaders/programs/pipelines (returning a launch function/handle from binding manifests; `BindGroup`s / VAOs and uniform buffers are pre-allocated at `init()`/`loadDataset()` so `run()` performs zero allocations during animations);
- allocate and manage GPU resources declared by manifests (buffers/textures, staging buffers for test/debug readback, with contiguous `city-major` ray indexing `ray = cityIndex * N + azimuthIndex` for coalesced 64-thread workgroup access);
- provide upload/download helpers only for allowed modes (upload/init and test/debug readback);
- bind resources and dispatch generator work (compute pass / transform feedback / render-to-texture pass as selected by implementation);
- provide synchronization/barrier/submit helpers and per-pass timing/metrics hooks (excluding readback time in `test` mode);
- release all GPU resources on orchestrator dispose or profile replacement.

Contract rules:

- one `gpuFramework` instance per active profile/orchestrator;
- generators do not create global GPU contexts; they use the injected `gpuFramework` service;
- profile-specific implementation is allowed, but exposed service contract is stable.

### 9.3 Manifest schema

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | string | yes | Stable generator ID (kebab-case). |
| `version` | semver/string | yes | Manifest version. |
| `kind` | enum | yes | `cpu`, `gpu`, `hybrid`. |
| `ownerModule` | string | yes | Path to the generator folder entry point (`src/compute/generators/<id>/index.ts`). |
| `inputs` | ResourceRef[] | yes | Declared input resources. |
| `outputs` | ResourceRef[] | yes | Declared output resources. |
| `dependencies` | string[] | yes | Generator IDs / resource dependencies for DAG edges. |
| `bindings` | Binding[] | yes | Logical binding names, access (`read`/`write`/readwrite`), layout/format, location (`cpu`,`gpu`,`shared`). |
| `scopes` | enum[] | yes | Produced/consumed scopes (`dataset`,`topology`,`on-demand`,`ephemeral`). |
| `sizePolicy` | object | yes | `fixedMax`/`dynamic`/`derived`, allocator owner, max bounds. |
| `numeric` | object | yes | Units, precision, tolerance class, deterministic tie-break rules. |
| `triggers` | string[] | yes | Input/state changes that dirty outputs. |
| `validation` | Rule[] | yes | Shape/count/range/index/NaN/infinity checks. |
| `variantGroup` | object | no | Radio-group discriminant `{ group, discriminant, label, default? }` when multiple generators produce the same resource. |
| `debug` | object | no | Readback enablement, timing labels, metrics. |

The manifest is stored as `manifest.json` in the generator folder. The loader parses `manifest.json` and validates it with the Valibot `generatorManifestSchema`. Missing, parse, or schema errors report folder, file, and field and fail creation with `MANIFEST_INVALID`.

### 9.4 ResourceRef schema

| Field | Type | Required | Description |
|---|---|---|---|
| `name` | string | yes | Logical resource name. |
| `type` | string | yes | Typed array/struct/buffer/texture/schema ID. |
| `scope` | enum | yes | `dataset`/`topology`/`on-demand`/`ephemeral`. |
| `lifetime` | enum | yes | `persistent`/`annual`/`transient`. |
| `location` | enum | yes | `cpu`/`gpu`/`shared`. |
| `optional` | boolean | yes | Optional input/output flag. |
| `publish` | boolean | yes | Whether output may be published to adapters/UI. |

### 9.5 Generator package layout and discovery (normative)

Each generator is a folder `src/compute/generators/<generator-id>/` with one manifest file, a uniform entry point, and its shaders:

```text
src/compute/generators/<generator-id>/
  manifest.json          # generator capability manifest (JSON)
  index.ts               # uniform entry point: exports manifest + createGenerator()
  generator.ts           # optional shared/CPU implementation
  shaders/
    webgpu.wgsl          # WebGPU compute shader (kind gpu/hybrid)
    webgl2.vert          # WebGL2 transform-feedback vertex shader (when needed)
    webgl2.frag          # WebGL2 render-to-texture fragment shader (when needed)
  README.md              # optional notes
```

Discovery and init rules:

- The loader scans generator folders in deterministic order (lexicographic folder/generator ID) and reads `manifest.json` from each folder; missing `manifest.json` is `MANIFEST_INVALID`.
- Each manifest is validated with `generatorManifestSchema`; the resulting manifests are assembled into the DAG. Folder, file, and field are reported on errors.
- The folder entry point `index.ts` exports the manifest and a factory producing a `Generator` (`init`/`run`/`dispose`). Undeclared inputs, outputs, or bindings are rejected by contract tests/runtime validation.
- After DAG validation, the core instantiates every generator and calls `init(context)` in DAG topological order (lexicographic tie-break for independent generators) before any `run()`. `init` prepares shared context and must not emit outputs.
- If an `init` fails, already-initialized generators are disposed in reverse order and no session is created.
- GPU/hybrid generator shaders live in the generator folder and are compiled through the injected `gpuFramework` service; ready shaders are never inlined in renderer adapters.

## 10. Generator contracts (full)

The following contracts are normative. All generators must provide implementations for active runtime profile paths required by project (`webgpu` and `webgl2`) and CPU/TS oracle where relevant. Algorithm may differ by profile; contract/tolerances must not.

| ID | Generator | Inputs (name:type/scope) | Outputs (name:type/scope) | Main formula/contract | Dirty triggers | Validation/tolerance |
|---|---|---|---|---|---|---|
| REQ-GEN-001 | `csv-analysis` | `csvFiles:text/dataset` | `csvDiagnostics:struct/dataset`, `csvTables:table[]/dataset` | Parse all CSV rows; detect dialect/headers/types; no silent row drop. | dataset source change | exact line/column diagnostics; no missing-file false pass |
| REQ-GEN-002 | `dataset-normalization` | `csvTables`, `geojson?` | `preparedData:struct/dataset`, `cityIndexTable:uint32/dataset`, `modeTable:struct/dataset`, `networkEdges:struct/dataset` | Sort cities by `cityCode`; deg->rad; kph->m/s; dense indices; `eYearEnd` default to dataset last year. | dataset source change | deterministic output; unique `cityCode`; valid refs only |
| REQ-GEN-003 | `enrichment-index` | `preparedData`, `enrichmentTables` | `enrichmentIndex:struct/dataset` | Strict join by `cityCode`; preserve rows per table contract; no overwrite. | dataset source change | unknown/duplicate diagnostics per rules |
| REQ-GEN-004 | `contour-nvectors` | `geojsonContours`, `maxSegmentRad:float/dataset` | `contourPoints:vec4[]/dataset`, `contourMeta:struct/dataset` | Open rings, optionally simplify redundant micro-segments within angular tolerance, densify by `maxSegmentRad`, convert lon/lat to ECEF unit n-vectors. | dataset/contour params | closed-ring rejection; finite vectors |
| REQ-GEN-005 | `city-contour-index` | `cityLonLat`, `contourPoints` | `cityContourIndex:int32[]/dataset` | Point-in-ring test; first containing contour index else -1. | dataset/contours | index in range or -1 |
| REQ-GEN-006 | `country-tessellation` | `contourPoints`, `contourMeta`, `spacing` | `countryMeshTopology:struct/topology` | Densify interior (fibonacci/lattice as detailed), triangulate (Delaunator), filter outside triangles. | contours/spacing/topology params | valid triangles; no NaN; deterministic |
| REQ-GEN-007 | `static-city-matrices` | `cityLonLat`, `earthRadius` | `cityNedToEcef:mat4[]/dataset` | Build N,E,D,summit columns per formulas (Section 4.1 general spec). | dataset/earth radius | orthonormal basis tolerance; matrix finite |
| REQ-GEN-008 | `cone-length-knn-base` | `cityNedToEcef`, `maxSectors=36`, `neighborLimit` | `coneLengthMeters:float/dataset`, `knnBasePool:struct/dataset` | Exhaustive pair scan; `theta=acos(clamp(dot))`; azimuth by local NED; sector best-K by `(distance,azimuthBits,cityIndex)`; spiral selection. | dataset | exact tie-break ordering; no dense pairwise required |
| REQ-GEN-009 | `knn-topology-regroup` | `knnBasePool`, `coneSectorCount` | `knnSelectedBySector:struct/topology` | Regroup 36-sector pool to factor-of-36 sector count; preserve spiral/depth ordering. | `coneSectorCount` | sector count in allowed factors; deterministic |
| REQ-GEN-010 | `speed-alpha-table` | `modeTable`, `speedSeries`, `yearSpan` | `annualGlobals:struct/dataset`, `modeSpeedMps:float[]/dataset`, `modeAlpha:float[]/dataset` | Yearly equation; `Vmax`; `alpha=atan(sqrt((Vmax/V)^2-1))`; inactive sentinel negative. | dataset | alpha finite or sentinel; road clamp rules |
| REQ-GEN-011 | `edge-transport-atlas` | `networkEdges`, `modeTable`, `cityNedToEcef` | `edgeAtlasStatic:struct/dataset`, `edgeRangesByCity:struct/dataset` | Build compact terrestrial/aerial edge atlas with year bounds, mode, azimuth/theta precomputed where contract allows. | dataset | valid edge refs; year bounds normalized |
| REQ-GEN-012 | `border-raycast-tpays` | `cityNedToEcef`, `contourPoints`, `contourMeta` | `tPaysRadians:float[C*360]/dataset` | Computed once at `N=360` (1° steps, `dataset` scope): intersect great-circle plane with contour edges; keep nearest valid forward side; `+inf` when none. Subsampled by `360/N`. | dataset/contours | angle in `[0,pi]` or `+inf`; azimuth-side validity |
| REQ-GEN-013 | `cone-topology` | `cityCount`, `azimuthSampleCount` | `coneIndexBuffer:uint32/topology`, `coneBaseUv:float2[]/topology` | Build shared cone ring topology/index pattern. | azimuth sample count | index bounds valid |
| REQ-GEN-014 | `raw-cones` | `cityNedToEcef`, `knnSelectedBySector`, `annualGlobals/modeAlpha`, `edgeAtlasStatic`, `coneLengthMeters`, `year`, `attenuation` | `rawConeRimEcef:vec4[]/on-demand`, `coneAlphaByRay:float[]/on-demand` | Select active terrestrial alpha by azimuth with smoothstep directly from static `edgeAtlasStatic` + `modeAlpha` (`alpha < 0` = inactive); compute rim via NED->ECEF. | year, k/sector selection, attenuation, dataset | finite coords; alpha >= 0 |
| REQ-GEN-015 | `cone-intersections-exhaustive` | `rawConeRimEcef`, `knnSelectedBySector`, `kSelectedNeighbor` | `tConesMeters:float[]/on-demand` | Reference exhaustive neighbor-face intersection test; keep nearest valid hit per ray. | raw cones, k, neighbor set | parity reference; deterministic tie-break |
| REQ-GEN-016 | `cone-intersections-o7` | same as REQ-GEN-015 | `tConesMeters:float[]/on-demand` | Optimized 2D horizontal-disk (`r_2d <= L`) `[tEnter, tExit]` azimuth-arc culling (`cross2d`-oriented) in neighbor local NED; guarantees exact parity even for irregular `alpha` (`0..89.8 deg`). | raw cones, k, neighbor set | must match exhaustive within tolerance; fallback allowed by config |
| REQ-GEN-017 | `final-cone-geometry` (`cone-geometry` + `cone-projection`) | `rawConeRimEcef`, `coneAlphaByRay`, `tConesMeters`, `tPaysRadians`, `restrictionMode`, `projectionParams` | `coneFinalEcef:vec4[]/on-demand`, `coneUvs:float2[]/on-demand`, `coneVertices:buffer/on-demand` | Two-stage split: (1) `cone-geometry`: apply restriction (`VI=R*sin(tPays)/cos(tPays-alpha)`) -> `coneFinalEcef` + `coneUvs`; (2) `cone-projection`: project `coneFinalEcef` -> `coneVertices`. | year/restriction (`cone-geometry`), projection (`cone-projection`) | no NaN; projection change replays `cone-projection` only |
| REQ-GEN-018 | `curve-base-controls` | `edgeAtlasStatic`, `cityNedToEcef` | `curveBaseControls:struct/dataset` | Compute base Bezier controls (A,B,P0_hat,Q0_hat) from edge geometry. | dataset | finite controls; deterministic |
| REQ-GEN-019 | `curve-height-precompute` | `edgeAtlasStatic`, `annualGlobals`, `modeSpeedMps`, `yearSpan` | `curveHeightByEdgeYear:float[E*Y]/dataset` | Compute `speedRatio`, `L_target=theta*R*speedRatio`; solve `h` (`h<0` if inactive, `0` if `sr<=1`) via 5-point Gauss-Legendre + secant (`h0=0`, `h1=theta*R*max(1,sr-1)*0.5`, tol `10 m`, max `50` iters). | dataset/year tables | `h==0` when `sr<=1`; convergence within `10 m` |
| REQ-GEN-020 | `curve-topology` | `maxCurves`, `pointsPerCurve`, `radialSegments`, `curveRenderMode` | `curveIndexBuffer:uint32/topology`, `curveUv:float2[]/topology`, `bernsteinWeights:float[]/topology` | Build curve topology (polyline with line width, 2-vertex ribbon, or extruded tube), UV layout, and precomputed cubic Bernstein basis weights per sample. | curve topology params | index bounds valid |
| REQ-GEN-021 | `annual-curve-geometry` (`curve-geometry` + `curve-projection`) | `curveBaseControls`, `curveHeightByEdgeYear`, `edgeAtlasStatic`, `curveTopology`, `year`, `projectionParams` | `curveCenterlineEcef:vec4[]/on-demand`, `activeCurveCount:uint32/on-demand`, `curveVertices:buffer/on-demand` | Two-stage split: (1) `curve-geometry`: lookup `h`, evaluate Bezier with precomputed Bernstein weights, compact active curves; (2) `curve-projection`: emit polyline/ribbon/tube + project -> `curveVertices`. | year (`curve-geometry`), projection/tube/width (`curve-projection`) | active count correct; projection change replays `curve-projection` only |
| REQ-GEN-022 | `country-extrusion-projection` (`country-extrusion` + `country-projection`) | `countryMeshTopology`, `extrusion`, `projectionParams` | `countryExtrudedLonLat:vec4[]/on-demand`, `countryVertices:buffer/on-demand` | Two-stage split: (1) `country-extrusion`: apply extrusion height; (2) `country-projection`: project vertices. | extrusion (`country-extrusion`), projection (`country-projection`) | topology preserved; projection change replays `country-projection` only |
| REQ-GEN-023 | `query-index-runtime` | `preparedData`, `enrichmentIndex`, published annual context | `queryIndex:struct/runtime`, `inspectionViews:struct/runtime` | Build searchable/indexed views for UI query/inspection (worker). | dataset/year/filter requests | no stale publish; deterministic filtering |
| REQ-GEN-024 | generator package layout (all generators) | `manifest.json` in folder | `index.ts` entry point + shaders/ | Each generator is a folder `<generator-id>/` with `manifest.json`, a uniform `index.ts` entry point exporting manifest + lifecycle factory, and profile shaders when `kind` is `gpu`/`hybrid`. | folder structure/manifest change | `manifest.json` present; entry point matches `ownerModule`; shaders inside folder; undeclared resources rejected |
| REQ-GEN-025 | `terrestrial-arcs` | `cityNedToEcef`, `edgeOriginIndexes`, `edgeDestIndexes`, `edgeModeDenseIndexes`, `edgeYearBegins`, `edgeYearEnds`, `modeTerrestrialFlags`, `roadDenseIndex`, `year`, `pointsPerCurve`, optional `modeAlpha`/`modeCount`/`yearIndex` | `terrestrialArcCenterlineEcef:vec4[]/on-demand`, `terrestrialArcModeDenseIndexes:uint32[]/on-demand`, `activeTerrestrialArcCount:uint32/on-demand` | Compute deduplicated V-shaped broken arches in ECEF using exact 3D cone-ray intersection (`r_M = R*cos(theta/2) + R*sin(theta/2)*tan(theta/2 ∓ alpha)`) and a single exact midpoint vertex (`sMid = floor((P-1)/2)`) for active terrestrial edges faster than `Road`. | dataset/year/showTerrestrialArcs | undirected edge deduplication; road & non-terrestrial edges excluded; exact single midpoint apex |
| REQ-GEN-026 | `cone-seam-stitch` | `cityNedToEcef`, `rawConeRimEcef`, `coneAlphaByRay`, `coneModeIndexByRay`, `coneFinalEcef`, `coneUvs`, `baseIndexBuffer`, `knnSelectedBySector`, `tPaysRadians`, `coneRestrictionMode` | `stitchedConePositionsEcef:f32[]/on-demand`, `stitchedConeIndexBuffer:u32[]/on-demand` | Insert exact 3D triple-junction vertices where adjacent cone rays switch hit targets, eliminating triangular seam holes at any facet count. | year/coneRestrictionMode/coneFacetCount/kSelectedNeighbor | finite stitched vertices; valid indices; zero triple-junction gaps |
| REQ-GEN-027 | `terrestrial-corridor-surface` | `terrestrialArcCenterlineEcef`, `terrestrialArcModeDenseIndexes`, `activeTerrestrialArcCount`, `cityNedToEcef`, `roadAlpha`, `corridorProfileMode` | `corridorPositionsEcef:f32[]/on-demand`, `corridorIndexBuffer:u32[]/on-demand`, `corridorModeIndexByVertex:u8[]/on-demand` | Build volumetric corridor meshes descending from terrestrial arcs onto `road-only` cones for 4 cross-section profiles (`smooth`, `ogive`, `angular`, `far-cone`) without diluting cone colors. | year/coneShapeMode/corridorProfileMode | finite vertices; valid indices; mode colors preserved |
| REQ-GEN-028 | `time-space-anamorphosis` | `cityNedToEcef`, `edgeAtlasStatic`, `speedAlphaTable`, `year`, `anamorphosisPercent` | `deformedCityNedToEcef:mat4[]/on-demand`, `cityDisplacementMeters:f32[]/on-demand`, `pinnedMask:u8[]/on-demand` | Pin cities on `SMax` (`0` move), apply spherical MDS to unpinned cities blended by `anamorphosisPercent/100`, and recompute directional `cos(alpha') = clamp((d'/d)*cos(alpha), cos(89.8°), 1)` so 3D ETG segment lengths match travel durations. | year, anamorphosisPercent | pinned `SMax` cities move `0`; finite matrices on sphere `R` |
| REQ-GEN-029 | `time-space-anamorphosis-azimuthal` | `cityNedToEcef`, `edgeAtlasStatic`, `speedAlphaTable`, `year`, `anamorphosisPercent`, `centerCityIndex` | `deformedCityNedToEcef:mat4[]/on-demand`, `cityDisplacementMeters:f32[]/on-demand`, `pinnedMask:u8[]/on-demand` | City-centered azimuthal ETG anamorphosis variant (`variantGroup: "anamorphosis"`): keeps pole city and `SMax` cities fixed, stretches unpinned cities radially via Dijkstra shortest travel time, and updates directional `alpha'(i, theta)`. | year, anamorphosisPercent, centerCityIndex | pole & `SMax` cities move `0`; finite matrices on sphere `R` |
| REQ-GEN-030 | `cone-flat-junction` | `cityNedToEcef`, `coneAlphaByRay`, `coneFinalEcef`, `knnSelectedBySector`, `neighborLimit`, `kSelectedNeighbor` | `coneFoldedEcef:f32[]/on-demand`, `junctionPositionsEcef:f32[]/on-demand`, `junctionIndices:u32[]/on-demand` | Piste A (`variantGroup: "cone-flat-junction"`, default): GTS-preserving V-fold junction between flat `0°` HST cones and steep neighbors (`d/4` valley + ascending strip to `0` at `d/2`, fading as `cos^2(dPhi)`), with WGSL/GLSL shaders. | year, coneShapeMode, kSelectedNeighbor | flat cones unchanged; midpoint ridge at `R`; outer cone remains regular |
| REQ-GEN-031 | `cone-flat-junction-dual-ring` | `cityNedToEcef`, `coneAlphaByRay`, `coneModeIndexByRay`, `coneFinalEcef`, `coneUvs`, `knnSelectedBySector`, `neighborLimit`, `kSelectedNeighbor` | `coneFoldedEcef:f32[]/on-demand`, `dualRingPositionsEcef:f32[]/on-demand`, `dualRingIndexBuffer:u32[]/on-demand` | Piste B (`variantGroup: "cone-flat-junction"`): unified 2-ring cone mesh (`apex -> midRing -> outerRim`, `2*N + 1` vertices/city) with WGSL/GLSL shaders; `midRing` at `d/4` and `outerRim` at `d/2` (altitude `0`) toward flat `0°` cones. | year, coneShapeMode, kSelectedNeighbor | unified `2*N + 1` topology; zero separate strip; regular exterior |
| REQ-GEN-032 | `cone-fast-subclip` | `cityNedToEcef`, `coneAlphaByRay`, `coneFinalEcef`, `knnSelectedBySector`, `neighborLimit`, `kSelectedNeighbor` | `coneSubclippedEcef:f32[]/on-demand` | Clips fast-cone (`alpha_c < alpha_nb`) rim vertices buried inside a slower neighbor's clipped footprint (`horizDist <= rimRadiusNb` and `wD > horizDist*tan(alpha_nb)`) back to the entry intersection (`Dresden/Berlin`) while preserving engulfed bypasses (`Köln/Bonn`), with WGSL/GLSL shaders. | coneFinalEcef, coneShapeMode, kSelectedNeighbor | `Dresden/Berlin` buried rims clipped; `Köln/Bonn` outer rims preserved |
| REQ-GEN-033 | `cone-isochrones` | `cityNedToEcef`, `coneFinalEcef`, `coneAlphaByRay`, `edgeAtlasStatic`, `centerCityIndex`, `thresholdsSeconds` | `isochroneLineVerticesEcef:f32[]/on-demand`, `isochroneLineIndices:u32[]/on-demand` | Computes Dijkstra shortest travel times from `centerCityIndex` (active edges + implicit road fallback) and extracts 3D isochrone contour segments (`1 h / 2 h / 4 h`) along clipped cone surfaces. | year, centerCityIndex, coneFinalEcef | `travelTimeSeconds[center] == 0`; finite contours within clipped cone rims |
| REQ-GEN-034 | `temporal-differential` | `travelTimeYear1Seconds`, `travelTimeYear2Seconds`, `cityNedToEcef`, `coneAlphaByRay`, `knnSelectedBySector` | `deltaTSeconds:f32[]/on-demand`, `deltaColorsRgb:f32[]/on-demand` | Computes $\Delta T = T(y_2) - T(y_1)$ accessibility gains (green/red RGB mapping) and detects tunnel-effect cities bypassed under fast corridors (`detectTunnelEffectCities`). | year | finite `deltaColorsRgb`; `Bonn`-under-`Köln` tunnel detected |

### 10.1 Detailed generator contracts (CPU/GPU residency & expected pseudocode)

Every generator below follows the manifest contract (`init(context)` -> `run()` -> `dispose()`). GPU buffers are managed by `gpuFramework` with zero CPU readback in `production` mode.

#### `csv-analysis` / `dataset-normalization` / `enrichment-index` (REQ-GEN-001..003) — CPU -> GPU, `dataset`
- **Inputs (CPU)**: raw CSV buffers (`cities`, `transportModes`, `transportModeSpeeds`, `transportNetwork`, optional `populations`/enrichments) + optional GeoJSON.
- **Outputs (CPU & GPU)**:
  - CPU: `preparedData` (`cities` sorted by `cityCode` ascending, radians, enrichment CSR index), `yearSpan` (`firstYear, lastYear, yearCount`), `modeDenseIndexTable`.
  - GPU: `cityLonLatRadians` (`vec2<f32>[C]`), `gpuTransportModes` (`u32[M]`), `gpuTransportModeSpeeds`, `gpuTransportNetwork`.
- **Pseudocode**:
```text
parse and validate all CSVs (exact line/column diagnostics; no silent drop)
assert unique cityCode; assert exactly 1 case-insensitive 'road' mode with terrestrial=1
sort cities by cityCode asc; build cityCode -> denseIndex map; convert lon/lat deg -> rad
resolve network edges to dense indices; default empty eYearEnd -> lastYear
join enrichment CSVs strictly by cityCode (+ year if present) into CSR typed arrays
release raw CSV text unless debug retention enabled; upload compact typed buffers to GPU
```

#### `contour-nvectors` / `city-contour-index` / `country-tessellation` (REQ-GEN-004..006) — CPU -> GPU
- **Inputs**: GeoJSON outer rings, `maxSegmentRad`, `cityLonLat`, `spacing`.
- **Outputs**:
  - `contour-nvectors` (`dataset`): CPU `countryContours`; GPU `contourPoints` (`vec4<f32>` unit ECEF n-vectors + `contourIndex`), `contourMeta` (`offset, size`).
  - `city-contour-index` (`dataset`): GPU/CPU `cityContourIndex` (`Int32Array[C]`, `-1` if outside).
  - `country-tessellation` (`topology`): GPU/CPU `countryMeshTopology` (`vertices vec4`, `indices u32`, `uvs vec2`).
- **Pseudocode**:
```text
contour-nvectors:
  for each Polygon/MultiPolygon exterior ring: openRing -> densifyRing(maxSegmentRad) -> n-vector [cosφ cosλ, cosφ sinλ, sinφ, contourIdx]
city-contour-index:
  for each city: spherical-cap prefilter -> winding point-in-ring(eps=1e-12) -> first matching contour or -1
country-tessellation:
  project contour to local azimuthal equidistant -> offset lattice(spacing) -> Delaunator -> filter centroids outside exterior/inside holes -> emit unit ECEF + indices + UVs
```

#### `static-city-matrices` (REQ-GEN-007) — CPU -> GPU, `dataset`
- **Inputs**: `cityLonLatRadians`, `R = 6371000 m`.
- **Outputs (CPU & GPU)**: `cityNedToEcef` (`mat4<f32>[C]`, 64 B/city: columns `[N, E, D, summit]`).
- **Pseudocode**:
```text
for each city (phi, lambda):
  summit = R * [cosφ*cosλ, cosφ*sinλ, sinφ]
  north  = [-sinφ*cosλ, -sinφ*sinλ, cosφ]
  east   = [-sinλ, cosλ, 0]
  down   = [-cosφ*cosλ, -cosφ*sinλ, -sinφ]
  store column-major [north, east, down, summit]
```

#### `cone-length-knn-base` (REQ-GEN-008) — GPU (fused stream, Option A), `dataset`
- **Inputs (GPU)**: `cityNedToEcef`, `maxSectors = 36`, `neighborLimit = min(C - 1, 100)`.
- **Outputs (GPU)**: `coneLengthMeters` (`f32`, `4 B`), `knnBasePool` (`u32[C * neighborLimit]`, `~2 MB` for 5,000 cities, packed `(distanceBits/idx)` + azimuth metadata). Ephemeral intermediate workspace (e.g., tiled by ~500 cities `~7.2 MB` in WebGL2 textures or WebGPU workgroup shared memory) is released immediately after spiral compaction.
- **Pseudocode**:
```text
// 1 workgroup per origin city i (no persistent C^2 pairwiseTable)
for j in 0..C-1 (j != i):
  theta = acos(clamp(dot(u_i, u_j), -1, 1))
  maxTheta_i = max(maxTheta_i, theta)
  t = u_j - dot(u_i, u_j) * u_i
  az = normalize2Pi(atan2(dot(E_i, t), dot(N_i, t)))
  sector = floor(az * 36 / (2*pi))
  insert (theta, azimuthBits(az), j) into sector top-K ordered by (theta, azimuthBits, j)
reduce global maxPairDistanceRadians = max_i(maxTheta_i)
coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)
spiral-collect across 36 sectors (depth 0, 1, ...) -> knnBasePool[i * neighborLimit + k]
```

#### `knn-topology-regroup` (REQ-GEN-009) — GPU, `topology`
- **Inputs (GPU)**: `knnBasePool`, `coneSectorCount` (factor of 36).
- **Outputs (GPU)**: `knnSelectedBySector` (`u32[C * neighborLimit]`).
- **Pseudocode**:
```text
for each city i:
  re-bin knnBasePool[i] into coneSectorCount sectors using azimuthBits
  collect in spiral order (1 per sector per depth layer) -> knnSelectedBySector[i]
```

#### `speed-alpha-table` / `edge-transport-atlas` (REQ-GEN-010..011) — CPU -> GPU, `dataset`
- **Role & residency**: `speed-alpha-table` precomputes yearly mode speeds, `Vmax`/`SMax`, `SRoad`, and `alpha` angles across `[firstYear, lastYear]` (supporting `excludedModeDenseIndexes` when modes are set to `ignore`). `edge-transport-atlas` builds compact static terrestrial and non-terrestrial edge tables with precomputed `theta` and `azimuthBits`.
- **Formulas**:
  - Excluded non-road mode `m ∈ excludedModeDenseIndexes`: `modeAlpha[y, m] = -1` (inactive sentinel) and excluded from `Vmax(y)`.
  - `Vmax(y) = max_{m active, m ∉ excluded} V(y, m)`; `SpeedRatio(y) = Vmax(y) / V(y, road)`.
  - `modeAlpha[y, m] = atan(sqrt((Vmax(y) / V(y, m))^2 - 1))` when active, else `-1.0`.
- **Outputs (CPU & GPU)**:
  - `annualGlobals` (`vec4<f32>[Y]`: `Vmax, Vroad, roadAlpha, pad`), `modeSpeedMps` (`f32[Y*M]`), `modeAlpha` (`f32[Y*M]`, `< 0` when inactive/ignored).
  - `edgeAtlasStatic` (terrestrial bidirectional edges sorted by `(origin, dest, mode)` + non-terrestrial curve edges with `theta`, `yearsPacked`, `modeDense`), `edgeRangesByCity` (`offset, count`).
- **Pseudocode**:
```text
for each year y in yearSpan:
  interpolate/extrapolate mode speeds (linear between points, hold before first, linear extrap after last)
  clamp active terrestrial modes < Vroad to Vroad (+ diagnostic)
  Vmax = max over active modes NOT in excludedModeDenseIndexes
  for each mode m:
    if (m != road and m in excludedModeDenseIndexes) or inactive: modeAlpha[y, m] = -1.0
    else: modeAlpha[y, m] = atan(sqrt((Vmax / V[y, m])^2 - 1))
split networkEdges: terrestrial -> emit (o->d, d->o) with pairMetrics(o,d) sorted by origin; non-terrestrial -> curve atlas
```

#### `border-raycast-tpays` (REQ-GEN-012) — GPU, `dataset` (fixed `N = 360`)
- **Role & residency**: Precomputes great-circle ray distances from each city to its containing country contour at `N = 360` (1° steps) once per dataset; downstream consumers sample it continuously via `sampleTpaysContinuous` (linear interpolation with `0°/360°` wrap-around).
- **Inputs (GPU)**: `cityNedToEcef`, `cityContourIndex`, `contourPoints`, `contourMeta`.
- **Outputs (GPU)**: `tPaysRadians` (`f32[C * 360]`, `+Infinity` if no forward hit).
- **Pseudocode**:
```text
// 1 thread per (city c, degree d in 0..359)
theta = d * 2*pi / 360
dir = cos(theta)*N_c + sin(theta)*E_c
N_gc = normalize(cross(u_c, dir))
minAngle = +Infinity
for each edge (A, B) of contour[cityContourIndex[c]]:
  k = -dot(A, N_gc) / dot(B - A, N_gc)
  if k in [0, 1]:
    p = normalize(A + k*(B - A))
    if dot(p, dir) > 0: minAngle = min(minAngle, acos(clamp(dot(u_c, p), -1, 1)))
tPaysRadians[c * 360 + d] = minAngle
```

#### `cone-topology` / `raw-cones` / `cone-intersections-*` (REQ-GEN-013..016)
- **`cone-topology` (CPU -> GPU, `topology`)**: builds shared `coneIndexBuffer` (`C * N * 3` `u32`) and `coneBaseUv` for `N = coneFacetCount` (`12..360`).
- **`raw-cones` (GPU, `on-demand`)**: evaluates per-ray slope `alpha` according to `coneShapeMode`:
  - `road-only` / `deformed`: uniform `roadAlpha(y)` on all rays (`coneModeIndexByRay = roadDenseIndex`);
  - `fastest-terrestrial`: uniform `min_{e active terrestrial at city c} modeAlpha[y, mode(e)]` (fallback `roadAlpha`);
  - directional mode (when azimuthal interpolation is active): smoothstep between circular inf/sup active terrestrial edges clamped by `attenuation`.
```text
// 1 thread per ray (c, i in 0..N-1)
theta_i = f32(2*pi*i / N)
alpha = resolveAlphaByConeShapeMode(c, theta_i, year, edgeAtlasStatic, modeAlpha, roadAlpha, attenuation)
v_ned = L * [cos(alpha)*cos(theta_i), cos(alpha)*sin(theta_i), sin(alpha)]
rawConeRimEcef[ray] = M_c * vec4(v_ned, 1.0); coneAlphaByRay[ray] = alpha
```
- **`cone-intersections-exhaustive` / `cone-intersections-o7` (GPU, `on-demand`)**: Möller–Trumbore against `kSelectedNeighbor` neighbors (`default 36`) from `knnSelectedBySector`. O7 intersects the ray with the neighbor's horizontal bounding disk (`r_2d <= L`) to obtain `[tEnter, tExit]` and tests only the `cross2d`-oriented azimuth arc `[fA, fB]` (±1 face). When `ignoreSteeperEngulfed` is enabled (`fastest-terrestrial`), a ray skips clipping against neighbor `nb` if `nb` is steeper (`alpha_nb > alpha_ray + 1e-4`) and `nb`'s apex lies inside/below the ray's cone (`dot(u_c, u_nb) * cos(alpha_ray) ...` / geometric engulfment test) -> `tConesMeters[ray]`.

#### `cone-geometry` & `cone-projection` (REQ-GEN-017) — GPU, `on-demand`
- **Role & residency**: `cone-geometry` applies `coneRestrictionMode` (`raw`, `cones-only`, `countries-only`, `countries-and-cones`) in ECEF using `sampleTpaysContinuous`; `cone-projection` projects final ECEF positions to the blended 3D projection (`mix(projStart, projEnd, percent/100)`), keeping `zCoeff` inactive in `globe` projection.
```text
// cone-geometry
tPays = sampleTpaysContinuous(tPaysRadians, c, theta_i)
VI = (tPays < pi/2 + alpha) ? R * sin(tPays) / cos(tPays - alpha) : +Infinity
t_eff = selectByRestrictionMode(t_raw, tConesMeters[ray], VI)
coneFinalEcef[ray] = summit_c + normalize(rawRim - summit_c) * t_eff
coneUvs[ray] = ecefToEquirectangularUv(coneFinalEcef[ray])
// cone-projection
coneVertices[v] = mix(projStart(coneFinalEcef[v]), projEnd(coneFinalEcef[v]), percent/100)
```

#### `cone-seam-stitch` (REQ-GEN-026) — CPU -> GPU, `on-demand`
- **Role & residency**: Post-processes `coneFinalEcef` and `baseIndexBuffer` to eliminate triangular seam holes at triple junctions (where adjacent cone rays `f` and `f+1` switch hit target between different neighbor cones or borders, especially visible at low `coneFacetCount` or in Blender), respecting `ignoreSteeperEngulfed` in `fastest-terrestrial` mode.
- **Formula & algorithm**: When `evalRayWinner(f).targetId != evalRayWinner(f+1).targetId` (excluding raw `-1`), binary-search (10 iterations) the azimuth `theta* ∈ [theta_f, theta_{f+1}]` where the two winning surfaces meet; when both rays hit a border (`targetId == -2`) with a sharp radial jump (`|tEff_f - tEff_next| > 0.005 * R`, `isBorderStep`), insert the midpoint border vertex `P*`; split triangle `(apex, f, f+1)` into `(apex, f, P*)` and `(apex, P*, f+1)`.
- **Pseudocode**:
```text
copy base vertices and baseIndexBuffer
for each city c and base sector triangle (apex, f, fNext):
  wA = evalRayWinner(c, theta_f, ignoreSteeperEngulfed); wB = evalRayWinner(c, theta_fNext, ignoreSteeperEngulfed)
  isBorderStep = (wA.targetId == -2 && wB.targetId == -2 && abs(wA.tEff - wB.tEff) > 0.005 * R)
  if wA.targetId != -1 and wB.targetId != -1 and (wA.targetId != wB.targetId or isBorderStep):
    thetaStar = isBorderStep ? 0.5*(theta_f + theta_fNext) : binarySearchTransition(theta_f, theta_fNext, 10 iters)
    P_star = evalSurfacePoint(c, thetaStar)
    idxStar = appendVertex(P_star, uv(P_star), mode(f))
    replace triangle with (apex, f, idxStar) and (apex, idxStar, fNext)
```

#### `curve-base-controls` / `curve-height-precompute` / `curve-topology` / `curve-geometry` & `curve-projection` (REQ-GEN-018..021)
- `curve-base-controls` (CPU -> GPU, `dataset`): `P0_hat = normalize(A + (B-A)*0.25)`, `Q0_hat = normalize(A + (B-A)*0.75)`.
- `curve-height-precompute` (GPU, `dataset`): for each `(edge, year)`: if inactive `h = -1`; else `Vmodel` (2000 km rule), `speedRatio = Vmax*theta/(2*Vmodel)`, if `speedRatio <= 1` then `h = 0`, else 50-iter secant (`tol = 10 m`) with 5-pt Gauss-Legendre `bezierArcLength` -> `curveHeightByEdgeYear[edge * Y + year]`.
- `curve-topology` (CPU -> GPU, `topology`): builds `curveIndexBuffer`, `curveUv`, and `bernsteinWeights` per sample (`curvePointsPerCurve` in `6..64`, default `24`).
- `curve-geometry` (GPU, `on-demand`): compacts active curves for `year`, reads `h`, builds `P = P0_hat*(R+h)`, `Q = Q0_hat*(R+h)`, evaluates `B(t)` with precomputed Bernstein weights -> `curveCenterlineEcef` + `activeCurveCount`.
- `curve-projection` (GPU, `on-demand`): emits polyline (line width), 2-vertex ribbon, or solid extruded tube (`tubeRadius = arcThickness * 100 m` for `arcThickness` in `1..50`, `radialSegments = max(6, round(coneFacetCount / 3))`, plus endpoint spheres with matching `slices = radialSegments` and `stacks = max(4, round(slices / 2))`) and applies `mix(projStart, projEnd, percent/100)` -> `curveVertices`.

#### `country-extrusion` & `country-projection` (REQ-GEN-022) — GPU, `on-demand`
- `country-extrusion`: applies `extrusion` height (`0..90%` of `R`) to bottom/extruded vertices -> `countryExtrudedLonLat`.
- `country-projection`: applies `mix(projStart, projEnd, percent/100)` -> `countryVertices`.

#### `query-index-runtime` (REQ-GEN-023) — CPU Worker, `runtime`
- **Role & residency**: Runs in a dedicated query worker (`250 ms` debounce, latest-wins) over compact prepared SoA tables and enrichment CSR arrays (`enrichmentIndex`) to answer city search, typed filtering, and per-city annual inspection (`city.transportNet(year)`, `SMax`, `SRoad`, `SpeedRatio`) without touching renderer state.
- **Pseudocode**:
```text
on search/inspect(query, year, excludedModes):
  filter cities by text/attributes over preparedData + enrichmentIndex
  compute active edges for year from edgeAtlasStatic[edgeRangesByCity[c]]
  resolve SMax, SRoad, SpeedRatio excluding ignored modes
  return compact read-only InspectionView (discard if superseded by newer requestId)
```

#### `terrestrial-arcs` (REQ-GEN-025) — CPU -> GPU, `on-demand`
- **Role & residency**: Computes deduplicated undirected great-circle centerlines in ECEF for active terrestrial edges faster than `Road` (`Expressway`, `Train`, `HST`) in the selected year, excluding modes marked `ignore`, and placing each mode either below (`modeArcAbove[m] == 0`, default) or above (`modeArcAbove[m] == 1`) the city plane.
- **Formulas**:
  - Midpoint radial offset: `depth = min(0.9 * R, 0.5 * R * theta * tan(alpha(y, m)))`, `r_mid = (modeArcAbove[m] == 1) ? (R + depth) : (R - depth)` (fallback `R + 4000 m` if `alpha` unavailable).
  - Sampled along `pointsPerCurve` points as either V-shaped broken arch (`modeIsSmooth[m] == 0`) or smooth quadratic/cubic arch (`modeIsSmooth[m] == 1`).
- **Pseudocode**:
```text
seen = Set()
for each edge e:
  m = edgeModeDenseIndexes[e]
  if m == roadDenseIndex or modeTerrestrialFlags[m] != 1 or inactive(e, year): continue
  key = `${min(o, d)}:${max(o, d)}:${m}`
  if key in seen: continue; seen.add(key)
  theta = acos(clamp(dot(u_a, u_b), -1, 1))
  alpha = modeAlpha[yearIndex * modeCount + m]
  depth = (alpha > 0) ? min(0.9 * R, 0.5 * R * theta * tan(alpha)) : -4000
  midR = modeArcAbove[m] == 1 ? R + depth : R - depth
  emit pointsPerCurve ECEF samples (V-shaped broken or smooth arch) + modeDenseIndex
```

#### `terrestrial-corridor-surface` (REQ-GEN-027) — CPU -> GPU, `on-demand`
- **Role & residency**: Builds volumetric saddle corridor meshes descending from each active terrestrial arc (`terrestrial-arcs`) down onto the underlying `road-only` cones (`coneShapeMode == "deformed"`), preserving per-mode colors on the saddle without diluting base cone textures/colors.
- **Formulas**:
  - Transverse normalized coordinate `u_abs = |j| / K ∈ [0, 1]`, lateral half-width `effWidth = min(width, max(25_000, arcSpan * 0.45))` (`2.5x` for `far-cone`).
  - Road cone radius at sample: `r_cone = min(r_arc, R - min(0.9 * R, hypot(s_from_end, latOffset) * tan(roadAlpha)))`.
  - Cross-section profile `evalProfileBlend(u_abs, mode)`: `ogive = u^2`, `smooth = 3u^2 - 2u^3`, `angular = u`, `far-cone = u`.
  - City-node 2-segment alignment: for `P >= 6`, `w_mid = 0` for `s <= 2` and `s >= P - 3` (first 2 and last 2 segments strictly aligned on cone walls), else `w_mid = sin(pi * (s - 2) / (P - 5))`, `f = u_abs + w_mid * (evalProfileBlend(u_abs, mode) - u_abs)`.
  - Underlying cone clamping: `r_sample = max(r_sample, max_c (R - min(0.9 * R, dist_c * tan(roadAlpha))))` so no saddle facet protrudes beneath city cones. Modes set to `above` (`modeArcAbove == 1`) are excluded from saddle generation.
- **Pseudocode**:
```text
for each active terrestrial arc a:
  for s in 0..P-1 (t = s / (P - 1)):
    compute local tangent T and lateral binormal S = normalize(cross(T, u_arc))
    for j in -K..K (u_abs = |j|/K):
      r_cone = min(r_arc, R - min(0.9*R, hypot(sFromEnd, j/K * effWidth) * tan(roadAlpha)))
      f = u_abs + sin(pi * t) * (evalProfileBlend(u_abs, profileMode) - u_abs)
      r_sample = clampAboveCityCones(r_arc - f * (r_arc - r_cone), cityDirs, roadAlpha)
      emit ECEF position, equirectangular UV, and modeIndexByVertex
```

#### `time-space-anamorphosis` (REQ-GEN-028) — CPU, `on-demand`
- **Role & residency**: Computes ETG-preserving spherical MDS city displacements and directional cone slopes (`deformedCityNedToEcef`, `cityDisplacementMeters`, `pinnedMask`, `cityEffectiveAlphaByAzimuth`) when `anamorphosisPercent > 0`.
- **Formulas**:
  - `pinnedMask[c] = 1` if any active (`modeAlpha >= 0`) edge at `c` has `speed >= 0.999 * Vmax(y)` (ignored modes with `modeAlpha < 0` are excluded).
  - Target ETG angular distance: `targetTheta = min(0.85 * pi, origTheta * (Vmax / V_m))`.
  - Blend: `u'_c = normalize((1 - lambda) * u_c + lambda * u_mds_c)`, `lambda = anamorphosisPercent / 100` (exact `origMatrices` copied for pinned cities).
  - Directional slope coupling: `cos(alpha'_ij) = clamp((d'_ij / d_ij) * cos(alpha_ij), cos(89.8 deg), 1.0)`.
- **Pseudocode**:
```text
mark cities connected to Vmax as pinnedMask[c] = 1
if lambda == 0 or all cities pinned: return origMatrices (0 displacement)
for iter in 0..39:
  for each unpinned city i:
    accumulate spherical spring toward neighbor j at targetTheta = origTheta * (Vmax / V_m)
    update curDir[i] with damped step 0.25 and re-normalize onto unit sphere
blend origDir -> curDir by lambda, rebuild NED->ECEF matrices (copy exact orig for pinned)
for each city i and active link j: compute directional alpha'_ij = acos(clamp(d'_ij / d_ij * cos(alpha_ij), cos(89.8°), 1))
```

#### `time-space-anamorphosis-azimuthal` (REQ-GEN-029) — CPU, `on-demand` (`variantGroup: "anamorphosis"`)
- **Role & residency**: City-centered azimuthal ETG anamorphosis variant sharing `deformedCityNedToEcef` with `time-space-anamorphosis`.
- **Formulas**:
  - `pinnedMask[pole] = 1` and `pinnedMask[c] = 1` for `SMax`-connected cities (`modeAlpha >= 0 && speed >= 0.999 * vMax`).
  - Shortest terrestrial travel time `distTimeSec[c]` from `pole` via Dijkstra -> radial target angle `targetTheta = min(0.85 * pi, distTimeSec[c] * vMax / R)`.
  - Directional slope coupling: `cos(alpha'_ij) = clamp((d'_ij / d_ij) * cos(alpha_ij), cos(89.8°), 1.0)`.
- **Pseudocode**:
```text
pin pole and SMax-connected cities; run Dijkstra from pole over active terrestrial edges
for each unpinned city c: stretch along bearing from pole toward targetTheta blended by lambda
rebuild NED->ECEF matrices (exact orig for pinned) and directional alpha'(i, theta)
```

#### `cone-flat-junction` (REQ-GEN-030) — CPU, `on-demand`
- **Role in DAG**: Post-processes `coneFinalEcef` when `coneShapeMode === "fastest-terrestrial"` and at least one city has a flat `0°` cone (`V_fastest == SMax`, e.g. HST when `aircraft = Ignore`).
- **Scientific formulas & units**: For steep city $i$ ($\alpha_i > 10^{-4}$ rad) and flat neighbor $j$ ($\alpha_j \le 10^{-4}$ rad) at geodesic distance $d_{ij} = R\psi_{ij}$ and azimuth $\phi_{ij}$:
  - Valley ray length at $d_{ij}/4$: $L_{\text{valley}} = \frac{d_{ij}/4}{\cos\alpha_i}$ with directional blend weight $w(\Delta\phi) = \cos^2(\theta_r - \phi_{ij})$ for $|\Delta\phi| < \pi/2$.
  - Outer ridge at $d_{ij}/2$ on sphere $R$ (altitude $0$), blended smoothly back to the rim as $w \to 0$ so the exterior of city $i$'s cone stays regular.
  - GTS conservation: $\frac{d_{ij}/4}{\cos\alpha_i} + \frac{d_{ij}/4}{\cos\alpha_i} = \frac{d_{ij}/2}{\cos\alpha_i} \propto T_{\text{road}}(i, \text{mid})$.
- **Pseudocode**:
  1. Identify flat cities (`coneAlphaByRay[c * N] <= 1e-4`); return early if none.
  2. For each steep city, collect flat neighbors from `knnSelectedBySector[0..kMax-1]`.
  3. Clamp valley rim rays toward flat neighbors to $L_{\text{valley}}$ weighted by $\cos^2(\Delta\phi)$ and emit the ascending V-fold strip `junctionPositionsEcef` / `junctionIndices` back to $R$ at $d_{ij}/2$.

#### `cone-flat-junction-dual-ring` (REQ-GEN-031) — Hybrid CPU/GPU, `on-demand` (`variantGroup: "cone-flat-junction"`, Piste B)
- **Role in DAG**: Evaluable alternative to `cone-flat-junction` (Piste A) in the `"cone-flat-junction"` radio group.
- **Storage & Topology**: `2 * N + 1` vertices per city (`apex + midRing + outerRim`) and `3 * N` triangles per city (`1` inner fan + `2` outer quad triangles).
- **Pseudocode**:
  1. On normal sectors (`selfAlpha <= 1e-4` or no flat neighbor), place `midRing = 0.5 * (apex + rim)` and `outerRim = rim`.
  2. On steep sectors facing a flat neighbor, place `midRing` at the `d/4` valley and `outerRim` at the `d/2` ridge (`R`), blended by `cos^2(dPhi)` (WGSL/GLSL kernels + CPU oracle).

## 11. Diagrams

### 11.1 Use cases

```mermaid
flowchart LR
  User[User]
  Dev[Test/Benchmark Operator]
  Core[Core Orchestrator]
  Scene[Scene Adapter\nBabylon/Three]
  Worker[Dataset/Query Worker]

  User -->|Create orchestrators\nmulti-instance| Core
  User -->|Load dataset + profile| Core
  User -->|Change year/projection/params| Core
  User -->|Search/select/focus city| Core
  User -->|Inspect city details| Core
  Core --> Worker
  Core --> Scene
  Dev -->|Run test/debug mode\nwith explicit generator URLs| Core
  Dev -->|Run parity/benchmark tests| Core
  Dev -->|Run visual manual checks| Scene
```

### 11.2 Class diagram (high-level)

```mermaid
classDiagram
  class ShrivelingCore {
    +createOrchestrator(config) Orchestrator
  }

  class Orchestrator {
    -activeProfile
    -mode
    -dag
    -resourceRegistry
    -dirtySet
    +loadDataset(source)
    +replaceDataset(source)
    +updateModelParams(p)
    +updateSceneParams(p)
    +setActiveYear(y)
    +setProjection(p)
    +selectCity(id)
    +focusCity(id)
    +searchCities(q)
    +getCityInspection(id)
    +dispose()
  }

  class gpuFramework {
    -profile
    -deviceOrContext
    +compileFromBindingManifest(manifest) LaunchFn
    +allocateResource(ref)
    +submitReplay(passes)
    +readbackInTestMode(handle)
    +dispose()
  }

  class GeneratorManifest {
    +id
    +inputs[]
    +outputs[]
    +dependencies[]
    +bindings[]
    +scopes[]
    +sizePolicy
    +numeric
    +triggers[]
    +validation
  }

  class Generator {
    +init(context)
    +run()
    +dispose()
  }

  class ResourceRegistry {
    +register(resource)
    +resolve(name)
    +publish(name, handle)
    +release(scope)
  }

  class SceneAdapter {
    +mount(target)
    +resetAndInitLightsTextures(textures)
    +applyPublishedState(state)
    +applyViewState(state)
    +resolvePick(hit)
    +dispose()
  }

  class QueryWorker {
    +index(data)
    +search(query)
    +cancelStale()
  }

  ShrivelingCore --> Orchestrator : creates (multi-instance)
  Orchestrator --> gpuFramework : owns
  Orchestrator --> GeneratorManifest : cross-validates
  Orchestrator --> Generator : schedules in DAG order
  Orchestrator --> ResourceRegistry : manages
  Orchestrator --> QueryWorker : delegates search
  Generator --> gpuFramework : uses LaunchFn
  SceneAdapter --> Orchestrator : consumes published GPU/CPU handles
```

### 11.3 Sequence diagram (creation, dataset load, and split geometry/projection replay)

```mermaid
sequenceDiagram
  participant App as App / UI
  participant Core as ShrivelingCore
  participant Orch as Orchestrator
  participant GPU as gpuFramework
  participant Gen as Generators (DAG)
  participant Scene as SceneAdapter (Babylon/Three)

  App->>Core: createOrchestrator(sceneContext, profile, mode, textures)
  Core->>GPU: init context + shader cache
  Core->>Scene: reset scene + lights + textures
  Core->>Orch: discover manifests + bidirectional I/O check + build DAG
  loop DAG topological order
    Orch->>Gen: init(context, gpuFramework, mode, logger?)
  end
  Core-->>App: orchestrator ready

  App->>Orch: loadDataset(csvFiles, geojson)
  Orch->>Gen: run dataset & topology generators (incl. tPays N=360, curve-heights)
  Orch->>Scene: atomic publish (GPU vertex/index/UV handles)

  Note over App,Scene: Projection animation (10-frame coalescing)
  App->>Orch: setProjection(start, end, percent)
  Orch->>Gen: run cone-projection, curve-projection, country-projection only
  Orch->>GPU: single submit()
  Orch->>Scene: atomic publish updated vertex buffers (zero readback)
```

### 11.3 Activity diagram (dataset load / replay)

```mermaid
flowchart TD
  A[User requests dataset load] --> B[Worker parses CSV/GeoJSON]
  B --> C{Structural validation OK?}
  C -- No --> D[Keep previous published scene/data\nPublish diagnostics]
  C -- Yes --> E[Clear old scene primitives\nRelease old dataset resources]
  E --> F[Prepare normalized compact data]
  F --> G{Preparation OK?}
  G -- No --> H[No partial scene\nPublish explicit error]
  G -- Yes --> I[Build static/topology/annual resources]
  I --> J[Run minimal DAG replay]
  J --> K[Atomic publish outputs]
  K --> L[Adapters render published state]
```

### 11.4 State diagram (session/runtime)

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> LoadingDataset: loadDataset
  LoadingDataset --> Ready: validation+prep+publish ok
  LoadingDataset --> Error: validation/prep failure
  Ready --> Replaying: dirty model/scene/year change
  Replaying --> Ready: atomic publish ok
  Replaying --> Error: runtime failure
  Ready --> LoadingDataset: replaceDataset
  Error --> LoadingDataset: loadDataset retry
  Ready --> Disposed: dispose
  Error --> Disposed: dispose
```

### 11.5 Terrestrial arcs, saddles, and seam-stitching dataflow

```mermaid
flowchart LR
  SCM["static-city-matrices"] --> TSA["time-space-anamorphosis\nREQ-GEN-028\nETG-MDS + directional alpha"]
  EA["edge-transport-atlas"] --> TA["terrestrial-arcs\nREQ-GEN-025"]
  SA["speed-alpha-table\nwith ignore exclusions"] --> TSA
  SA --> TA
  TSA --> RC["raw-cones\nconeShapeMode"]
  TSA --> TA
  TA --> TCS["terrestrial-corridor-surface\nREQ-GEN-027\n4 profiles + cone clamp + mask"]
  RC --> CI["cone-intersections-o7\nignoreSteeperEngulfed"]
  CI --> CG["cone-geometry\ncontinuous tPays"]
  CG --> CSS["cone-seam-stitch\nREQ-GEN-026\n3D triple-junctions"]
  CSS --> OUT["SceneAdapter\nBabylon / Three"]
  TCS --> OUT
```

## 12. Acceptance criteria (global)

- A1: No scientific logic in Vue/renderer adapters.
- A2: No production GPU readback for render data.
- A3: Dataset replacement never mixes old and new primitives.
- A4: `cone-intersections-o7` is accepted only with parity vs exhaustive + measured gain.
- A5: 10-frame coalescing and 250 ms query debounce are verified by tests.
- A6: Year/projection/parameter changes replay minimal subgraph only.
- A7: WebGPU and WebGL2 both pass contract/parity tests for supported generators.
- A8: All generator I/O validated against manifest schema and runtime checks.
- A9: Every generator is a folder with one manifest and uniform entry point; `ShrivelingCore` creation discovers manifests and calls `init` in DAG order before any `run`.

## 13. Traceability matrix (requirements -> tests -> lots)

| Requirement group | Primary tests (to implement) | Planned lot |
|---|---|---|
| REQ-SYS/CORE | `tests/core/session-api.test.ts`, `tests/core/events.test.ts` | L1-CONTRACTS, L21-UI-SHELL, L22-QUERY |
| REQ-DATA | `tests/data/csv-parse.test.ts`, `tests/data/validation.test.ts`, `tests/data/prepared-data.test.ts` | L4-CSV, L5-VALIDATION, L6-PREPARED, L7-WORKER-DATASET |
| REQ-ORCH-001..003, 010..011 | `tests/orchestrator/manifest-discovery.test.ts` | L2-CORE-SESSION |
| REQ-ORCH-004..009 | `tests/orchestrator/replay.test.ts` | L3-REPLAY |
| REQ-GPU-011 | `tests/orchestrator/gpu-island-chaining.test.ts` | GPU-island chaining |
| REQ-GEN-001..003 | generator unit tests + fixtures | L4-CSV, L5-VALIDATION, L6-PREPARED |
| REQ-GEN-004..006 | geometry generator unit tests | L8-GEO |
| REQ-GEN-007..008 | city matrix/KNN unit tests | L9-STATIC-CITY |
| REQ-GEN-009..017 | cone/KNN unit + parity tests + O7 benchmark | L11-CONE-BASE..L14-CONE-PARITY-BENCH |
| REQ-GEN-018..022 | curve/country parity + visual checks | L15-CURVES, L16-COUNTRIES |
| REQ-GEN-023 | query worker tests | L22-QUERY |
| REQ-GEN-024 | generator package layout/discovery fixture tests | L1-CONTRACTS, L2-CORE-SESSION, L8..L10 |
| REQ-GEN-025 | `tests/generators/terrestrial-arcs.test.ts` + `catalog.test.ts` | L15-CURVES |
| REQ-GEN-026 | `tests/generators/cone-seam-stitch.test.ts` | L11-CONE-BASE |
| REQ-GEN-027 | `tests/generators/terrestrial-corridor-surface.test.ts` | L15-CURVES |
| REQ-GEN-028 | `tests/generators/time-space-anamorphosis.test.ts` + `catalog.test.ts` | LOT-6 |
| REQ-GEN-029 | `tests/generators/time-space-anamorphosis-azimuthal.test.ts` + `catalog.test.ts` | LOT-9 |
| REQ-GEN-030 | `tests/generators/cone-flat-junction.test.ts` + `catalog.test.ts` | LOT-10 |
| REQ-GEN-031 | `tests/generators/cone-flat-junction-dual-ring.test.ts` + `catalog.test.ts` | LOT-11 |
| REQ-GEN-032 | `tests/generators/cone-fast-subclip.test.ts` + `catalog.test.ts` | LOT-15A |
| REQ-GEN-033 | `tests/generators/cone-isochrones.test.ts` + `catalog.test.ts` | LOT-17 |
| REQ-GEN-034 | `tests/generators/temporal-differential.test.ts` + `catalog.test.ts` | LOT-18 |
| REQ-GPU | runtime capability/fallback/memory tests | L17-WEBGPU, L18-WEBGL2, L19-ZERO-COPY, L24-PARITY |
| REQ-UI/QUERY | Playwright E2E + query worker tests | L21-UI-SHELL, L22-QUERY, L23-E2E |
| REQ-ORCH-014 | `tests/orchestrator/dag-snapshot.test.ts` + `tests/orchestrator/agnostic-pipeline.test.ts` | LOT-23 |
| REQ-UI-016 | `tests/e2e/pipeline-dag.spec.ts` + `tests/ui/ui-requirements.test.ts` | LOT-24 |
| REQ-TEST (global) | benchmark harness + manual visual notebook run | L24-PARITY..L27-DOCS |
