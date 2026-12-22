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
| REQ-CORE-001 | MUST | Core shall expose session lifecycle API: `createSession(config)`, `dispose()`. | Integration test creates and disposes session without leaks/errors. |
| REQ-CORE-002 | MUST | Core shall expose dataset API: `loadDataset(source)`, `replaceDataset(source)`. | Load/replace tests pass; old data cleared per rules. |
| REQ-CORE-003 | MUST | Core shall expose state/parameter APIs: `getPublishedState()`, `updateModelParams()`, `updateSceneParams()`, `setActiveYear()`, `setProjection()`. | Unit/integration tests verify validation and published state updates. |
| REQ-CORE-004 | MUST | Core shall expose interaction/query APIs: `selectCity()`, `focusCity()`, `searchCities()`, `getCityInspection()`. | UI/E2E tests verify behavior without scientific recompute. |
| REQ-CORE-005 | MUST | Core shall expose event subscription API with typed events (`dataset`, `runtime`, `replay`, `selection`, `query`, `error`). | Tests capture ordered events and payload shapes. |
| REQ-CORE-006 | MUST | Public API shall expose stable IDs and read-only getters/facades over compact prepared/indexed data; no mutable internal buffers or GPU handles are exposed for external mutation. No global in-memory runtime snapshot is created. | Type/API tests prevent mutable buffer exposure. |

## 5. Dataset and validation requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-DATA-001 | MUST | Loader shall parse and validate required CSVs (`cities`, `transportModes`, `transportModeSpeeds`, `transportNetwork`) and optional GeoJSON/enrichment tables. | Fixture tests cover valid/invalid inputs. |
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

L6 implementation details (normative choices): cities and modes are sorted ascending by code with dense indices; `lastYear` is the maximum across speed years and network year bounds; empty `eYearEnd` uses `lastYear`; network edges keep source order; speeds are `Float64Array` m/s series with `Int32Array` years; enrichment join keys are `cityCode` and `cityCode|year`; unkeyed enrichment tables are preserved without a join map; raw CSV retention is opt-in (`retainRawCsv`) and reported by `retainedRawCsvBytes`.

L7 implementation details (normative choices): the dataset worker protocol has `validate`, `prepare`, internal cleanup `discard`, and `progress` responses; `validate` performs classify/parse/validation and returns `validated` or an error payload with phase and diagnostics; `prepare` runs normalization and enrichment indexing, releases pending raw CSV in all cases, and returns the prepared dataset; unprepared validated requests are released after an inactivity timeout (default 30 s). Prepared typed-array `ArrayBuffer`s are collected (`collectDatasetTransferables`) and transferred by the browser Worker to avoid copies. Progress phases are `classify`, `parse`, `validate`, `prepare`, `enrichment`, exposed via per-call callbacks and controller `onProgress`. `DatasetController` keeps previous published data during validation, clears scene resources after validation before prepare, publishes only after prepare succeeds, has no cancel API and rejects concurrent loads with `RUNTIME_FAILURE`; controller dispose during validation discards the pending request and rejects; a scene cleanup failure during `dispose()` is recorded as `RUNTIME_FAILURE` without throwing; identifier/year integer validation is restricted to signed int32 from L5 onward; duplicate `(transportModeCode, year)` speed rows are rejected by validation diagnostics; browser module Worker entry and `VITE_ENABLE_SMOKE_HOOK=true` smoke hook enable real-Worker E2E coverage, and the smoke hook reports progress phases and a transferred prepared array (`firstCityCode`).

L8 implementation details (normative choices): `contour-nvectors` accepts GeoJSON `Polygon`, `MultiPolygon`, `Feature`, and `FeatureCollection`; the GeoJSON reader strips a closing duplicate point, while the lower-level `buildContourPointsFromRings` rejects closed rings (closed-ring rejection contract). Rings are densified by great-circle slerp so each segment is at most `maxSegmentRad` radians, then converted from lon/lat degrees to unit ECEF vectors; output is `contourPoints` (`Float64Array` stride 4: `x,y,z,contourIndex`) plus `contourMeta` (`offsets`, `featureIndices`, `polygonIndices`, `ringIndices`, `pointCount`) in deterministic feature/polygon/ring order. `city-contour-index` uses spherical winding with boundary inclusion (epsilon 1e-12) and a spherical-cap prefilter per contour; it returns the first containing contour index or -1, and accepts prepared city lon/lat radians. `country-tessellation` projects around a local azimuthal equidistant frame, builds an offset lattice of step `spacing`, triangulates with Delaunator, keeps triangles whose spherical centroid is inside an exterior ring and outside holes, and returns unit ECEF `vertices` (`Float64Array` stride 3), `indices` (`Uint32Array`), `vertexCount`, `triangleCount`; invalid spacing and inconsistent contour metadata are rejected. Compute manifests and catalogue expose the three generators in deterministic DAG order (`src/compute/catalog.ts`).

L9 implementation details (normative choices): `static-city-matrices` accepts interleaved `cityLonLat` (`Float64Array` stride 2, `[lonRad, latRad]`) and a finite positive `earthRadius`; each city gets a column-major `mat4` (`Float64Array` stride 16) with columns `[N, E, D, summit]`, where `N`, `E`, `D` are the right-handed local NED axes and `summit = R * u`; the bottom row is `[0, 0, 0, 1]`. `cone-length-knn-base` reads NED->ECEF matrices (finite, one Earth radius derived from summit length), defaults `maxSectors = 36` (integer in `[1, 65535]`) and `neighborLimit = min(cityCount - 1, 100)` (provided limits are clamped to that cap; negative/non-integer values are rejected). It streams exhaustive pairs per origin with no persistent dense pairwise table: `theta = acos(clamp(dot(u_i, u_j)))`, tangent `t = u_j - dot*u_i`, azimuth `atan2(E_i . t, N_i . t)` normalized to `[0, 2*pi)`, sector `min(maxSectors - 1, floor(azimuth * maxSectors / (2*pi)))`, and `azimuthBits = min(2^32 - 1, floor(normalize(azimuth) / (2*pi) * 2^32))`. Sector candidates sort by `(distanceRadians ascending, azimuthBits ascending, destinationCityIndex ascending)`; spiral selection visits sectors `0..maxSectors-1` per depth layer until `neighborLimit` slots or exhaustion. Output `knnBasePool` is a fixed-stride `cityCount * neighborLimit` struct with `counts`, `destinationCityIndex`, `distanceRadians`, `azimuthRadians`, `azimuthBits`, and `sectorIndices`; `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)` where `maxPairDistanceRadians` is the maximum pair angle over all cities (`0` for fewer than two cities). The catalogue adds `static-city-matrices` then `cone-length-knn-base` in deterministic DAG order.

L11 target structure (normative, pending implementation in `L11-GEN-PACKAGES`): every generator becomes a folder `src/compute/generators/<generator-id>/` containing one manifest file (`manifest.json`, `manifest.yaml`/`.yml`, or `manifest.toml`), a uniform `index.ts` entry point exporting the manifest and lifecycle factory, optional shared/CPU implementation code, and profile shaders under `shaders/` for `gpu`/`hybrid` generators. On `ShrivelingCore`/session creation, the core discovers all generator folders, validates their manifests with `generatorManifestSchema`, builds the DAG, then instantiates generators and calls `init(context)` in DAG topological order (lexicographic ID tie-break) before any `run()`. An `init` failure disposes already-initialized generators in reverse order and fails creation; session disposal disposes in reverse initialization order. Existing L8–L10 generators remain flat `.ts` files until `L11-GEN-PACKAGES` lands.

L10 implementation details (normative choices): `speed-alpha-table` consumes `modeTable`, one speed series per dense mode (`prepared.speeds.pointsByMode`), and an inclusive integer `yearSpan` (`yearSpanFromPrepared` derives begin/end from series bounds, network edge bounds, and `prepared.lastYear`). Yearly speed uses the L6 equation; missing years extrapolate/interpolate per that equation, empty series are inactive (`0` speed, `INACTIVE_ALPHA = -1`); active terrestrial modes slower than Road are clamped to Road speed and counted in `clampedCounts`. Tables are year-major at `yearIndex * modeCount + modeIndex`. `Vmax` is the maximum active mode speed per year; active mode alphas use `atan(sqrt((Vmax/V)^2 - 1))`; `roadAlpha` is Road's alpha or `pi/2` when absent/inactive; `terrestrialMinAlpha` is the minimum active terrestrial alpha or `pi/2`; `roadModeIndex` identifies the dense `Road` mode or `-1`. `edge-transport-atlas` validates city/mode references and 16-bit year bounds (`begin <= end`), sorts records by `(originCityIndex, destinationCityIndex, denseModeIndex, sourceOrder)`, stores destination (`Uint32Array`), mode (`Uint16Array`), canonical `azimuthBits` (`Uint32Array`), azimuth/theta radians (`Float64Array`), packed years (`low16 begin, high16 end`), and `edgePairIndexes = origin * cityCount + destination` (`Uint32Array`), plus per-city ranges (`offsets`, `counts`). `border-raycast-tpays` validates city matrices, contour metadata/offsets, and positive integer `azimuthSampleCount`; optional `cityContourIndex` selects one contour per city (invalid index produces `+Infinity`), otherwise all contours are tested. For each sample `theta_i = 2*pi*i/N`, ray direction is `d = cos(theta) N + sin(theta) E`, great-circle normal is `N_gc = normalize(u x d)`, and each contour edge `A -> B` intersects when `k = -(A . N_gc) / ((B - A) . N_gc)` is in `[0, 1]`, `p = normalize(A + k (B - A))` lies on the forward side (`p . d > 0`), and the smallest `acos(clamp(u . p))` in `[0, pi]` is kept; output is city-major `Float64Array` (`cityCount * azimuthSampleCount`) with `+Infinity` when no valid hit exists. Both `speed-alpha-table` and `border-raycast-tpays` reuse the shared flat matrix reader `src/compute/matrix-cities.ts`; the catalogue adds `speed-alpha-table`, `edge-transport-atlas` (dependency `static-city-matrices`), and `border-raycast-tpays` (dependencies `contour-nvectors`, `static-city-matrices`).

## 6. Orchestrator and replay requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-ORCH-001 | MUST | The orchestrator shall be created for one active compute profile (`webgpu` or `webgl2`); profile change requires a new orchestrator. | Integration test enforces recreate-on-profile-change. |
| REQ-ORCH-002 | MUST | Orchestrator shall load/validate manifests, build dependency DAG, and reject invalid graphs. | DAG validation tests catch cycles/missing inputs/type mismatches. |
| REQ-ORCH-003 | MUST | Inputs/outputs shall be named resources with declared scope/lifetime/location; generators exchange data via orchestrator-managed handles/references. | Contract tests verify resource resolution/bindings. |
| REQ-ORCH-004 | MUST | A change shall mark dependent resources dirty; replay shall execute only the minimal dirty subgraph in topological order. | Replay tests assert minimal executed generator set. |
| REQ-ORCH-005 | MUST | Model/scene parameter changes shall coalesce for 10 frames; latest value wins. | Timing test coalesces rapid changes into one replay. |
| REQ-ORCH-006 | MUST | Query/filter/search shall run in a separate worker with 250 ms debounce; latest request wins. | Worker tests verify stale-result suppression. |
| REQ-ORCH-007 | MUST | Replay outputs shall be published atomically after successful completion; no partial published state. | Failure-in-middle test keeps previous published outputs. |
| REQ-ORCH-008 | MUST | No heavy memory snapshot copy shall be used for UI consistency; published references/handles are switched atomically. | Design review + memory tests show no full-state duplication. |
| REQ-ORCH-009 | MUST | Selection/focus/hover/visibility/camera changes shall not trigger scientific replay. | Interaction tests assert zero generator replay. |
| REQ-ORCH-010 | MUST | On `ShrivelingCore`/session creation, the core shall discover every generator folder under the compute generator root, read its manifest (JSON, YAML, or TOML), validate it, and build the dependency DAG before any replay. | Discovery tests load JSON/YAML/TOML manifests from fixture folders; invalid manifest/multiple manifest files/cycles fail creation with `MANIFEST_INVALID` and no partial session. |
| REQ-ORCH-011 | MUST | After DAG validation, the core shall instantiate generators and call `init(context)` in deterministic DAG topological order (lexicographic ID tie-break) before any `run()`; an `init` failure shall dispose already-initialized generators in reverse order and fail creation. | Init-order test records `init` calls matching DAG order; failure test records reverse `dispose` calls and no session. |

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
| REQ-GPU-008 | MUST | A `GpuCompute` service shall exist per active orchestrator profile and shall own GPU context/device lifecycle, capability checks, shader/program/pipeline compilation and cache, resource allocation/binding helpers, and dispatch/submit for GPU generators. | Unit/integration tests verify creation, cache reuse, dispatch, and dispose per profile. |
| REQ-GPU-009 | MUST | `GpuCompute` shall expose timing/metrics and readback only in test/debug modes; it shall not expose production render-data readback. | Mode tests assert readback/timing hooks are gated. |
| REQ-GPU-010 | MUST | `GpuCompute` shall be created by the orchestrator/session for the selected profile and destroyed on dispose or profile change (new orchestrator). | Profile-change test creates a new service/orchestrator and releases previous GPU resources. |

## 8. UI/visualization requirements

| ID | Priority | Requirement | Acceptance criterion |
|---|---|---|---|
| REQ-UI-001 | MUST | UI shall provide explicit dataset/profile selection and explicit load action. | E2E test confirms no autoload and profile choice. |
| REQ-UI-002 | MUST | UI shall show loading phases and grouped diagnostics with file/line/column/value for structural errors. | E2E fixtures show diagnostics. |
| REQ-UI-003 | MUST | UI shall display globe 3D with countries/cities/curves/cones/labels after successful load. | Visual/manual + E2E assertions. |
| REQ-UI-004 | MUST | UI shall provide year, projection, cone, curve, country, and visibility controls with documented defaults/ranges. | Control tests validate bounds and effects. |
| REQ-UI-005 | MUST | Hover shall show compact city info without camera move; click shall select and open inspection; camera focus shall be explicit. | E2E interaction tests. |
| REQ-UI-006 | MUST | Selection shall persist across year/projection/view changes and inspection values shall refresh for current year. | E2E state tests. |
| REQ-UI-007 | MUST | Query/search shall support text and typed filters, run asynchronously, and never publish stale results. | Worker/UI tests. |

## 9. Generator manifest schema (detailed)

### 9.1 Generator lifecycle contract

- Each generator exposes `init(context)`, `run()`, and `dispose()`.
- `init(context)` receives the orchestrator-provided context (manifest, resolved resource bindings/handles, active-profile runtime services such as `GpuCompute` for GPU generators, and test/debug hooks) and prepares generator-local state. `init(context)` never computes or publishes outputs.
- `run()` takes no parameters and executes using the prepared local state plus manifest-declared bound resources.
- `dispose()` takes no parameters and releases generator-local resources.
- On `ShrivelingCore`/session creation, generator folder manifests are discovered and validated, the DAG is built, and `init(context)` is called for every generator in deterministic DAG topological order (lexicographic ID tie-break) before any `run()`. A failed `init(context)` disposes already-initialized generators in reverse order and fails creation.
- `dispose()` runs in reverse initialization order on session disposal.
- The orchestrator decides when to call `run()` based on DAG dirty state and coalescing rules.

### 9.2 GpuCompute service (profile runtime)

`GpuCompute` is the shared GPU runtime service for one orchestrator instance/profile. It is not a generator.

Responsibilities:

- own GPU backend context/device/queue (WebGPU) or GL/WebGL2 context + extensions/capabilities (WebGL2);
- validate capabilities/limits required by manifests (buffer sizes, storage/texture limits, timestamp support, float texture/renderability);
- compile and cache shaders/programs/pipelines (and reusable bind group / layout metadata where applicable);
- allocate and manage GPU resources declared by manifests (buffers/textures, staging buffers for test/debug readback);
- provide upload/download helpers only for allowed modes (upload/init and test/debug readback);
- bind resources and dispatch generator work (compute pass / transform feedback / render-to-texture pass as selected by implementation);
- provide synchronization/barrier/submit helpers and per-pass timing/metrics hooks;
- release all GPU resources on orchestrator dispose or profile replacement.

Contract rules:

- one `GpuCompute` instance per active profile/orchestrator;
- generators do not create global GPU contexts; they use the injected `GpuCompute` service;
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
| `debug` | object | no | Readback enablement, timing labels, metrics. |

The manifest is stored as a file in the generator folder: `manifest.json`, `manifest.yaml`/`manifest.yml`, or `manifest.toml`. The loader reads exactly one manifest per folder with that priority, parses it, and validates it with the Valibot `generatorManifestSchema`. Parse or schema errors report folder, file, and field and fail creation with `MANIFEST_INVALID`.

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
  manifest.json          # or manifest.yaml/.yml or manifest.toml
  index.ts               # uniform entry point: exports manifest + createGenerator()
  generator.ts           # optional shared/CPU implementation
  shaders/
    webgpu.wgsl          # WebGPU compute shader (kind gpu/hybrid)
    webgl2.vert          # WebGL2 transform-feedback vertex shader (when needed)
    webgl2.frag          # WebGL2 render-to-texture fragment shader (when needed)
  README.md              # optional notes
```

Discovery and init rules:

- The loader scans generator folders in deterministic order (lexicographic folder/generator ID) and reads one manifest per folder in priority order `manifest.json`, `manifest.yaml`/`manifest.yml`, `manifest.toml`; multiple manifest files in one folder is `MANIFEST_INVALID`.
- Each manifest is validated with `generatorManifestSchema`; the resulting manifests are assembled into the DAG. Folder, file, and field are reported on errors.
- The folder entry point `index.ts` exports the manifest and a factory producing a `Generator` (`init`/`run`/`dispose`). Undeclared inputs, outputs, or bindings are rejected by contract tests/runtime validation.
- After DAG validation, the core instantiates every generator and calls `init(context)` in DAG topological order (lexicographic tie-break for independent generators) before any `run()`. `init` prepares shared context and must not emit outputs.
- If an `init` fails, already-initialized generators are disposed in reverse order and no session is created.
- GPU/hybrid generator shaders live in the generator folder and are compiled through the injected `GpuCompute` service; ready shaders are never inlined in renderer adapters.

## 10. Generator contracts (full)

The following contracts are normative. All generators must provide implementations for active runtime profile paths required by project (`webgpu` and `webgl2`) and CPU/TS oracle where relevant. Algorithm may differ by profile; contract/tolerances must not.

| ID | Generator | Inputs (name:type/scope) | Outputs (name:type/scope) | Main formula/contract | Dirty triggers | Validation/tolerance |
|---|---|---|---|---|---|---|
| REQ-GEN-001 | `csv-analysis` | `csvFiles:text/dataset` | `csvDiagnostics:struct/dataset`, `csvTables:table[]/dataset` | Parse all CSV rows; detect dialect/headers/types; no silent row drop. | dataset source change | exact line/column diagnostics; no missing-file false pass |
| REQ-GEN-002 | `dataset-normalization` | `csvTables`, `geojson?` | `preparedData:struct/dataset`, `cityIndexTable:uint32/dataset`, `modeTable:struct/dataset`, `networkEdges:struct/dataset` | Sort cities by `cityCode`; deg->rad; kph->m/s; dense indices; `eYearEnd` default to dataset last year. | dataset source change | deterministic output; unique `cityCode`; valid refs only |
| REQ-GEN-003 | `enrichment-index` | `preparedData`, `enrichmentTables` | `enrichmentIndex:struct/dataset` | Strict join by `cityCode`; preserve rows per table contract; no overwrite. | dataset source change | unknown/duplicate diagnostics per rules |
| REQ-GEN-004 | `contour-nvectors` | `geojsonContours`, `maxSegmentRad:float/dataset` | `contourPoints:vec4[]/dataset`, `contourMeta:struct/dataset` | Open rings, densify by angular threshold, convert lon/lat to ECEF unit n-vectors. | dataset/contour params | closed-ring rejection; finite vectors |
| REQ-GEN-005 | `city-contour-index` | `cityLonLat`, `contourPoints` | `cityContourIndex:int32[]/dataset` | Point-in-ring test; first containing contour index else -1. | dataset/contours | index in range or -1 |
| REQ-GEN-006 | `country-tessellation` | `contourPoints`, `contourMeta`, `spacing` | `countryMeshTopology:struct/topology` | Densify interior (fibonacci/lattice as detailed), triangulate (Delaunator), filter outside triangles. | contours/spacing/topology params | valid triangles; no NaN; deterministic |
| REQ-GEN-007 | `static-city-matrices` | `cityLonLat`, `earthRadius` | `cityNedToEcef:mat4[]/dataset` | Build N,E,D,summit columns per formulas (Section 4.1 general spec). | dataset/earth radius | orthonormal basis tolerance; matrix finite |
| REQ-GEN-008 | `cone-length-knn-base` | `cityNedToEcef`, `maxSectors=36`, `neighborLimit` | `coneLengthMeters:float/dataset`, `knnBasePool:struct/dataset` | Exhaustive pair scan; `theta=acos(clamp(dot))`; azimuth by local NED; sector best-K by `(distance,azimuthBits,cityIndex)`; spiral selection. | dataset | exact tie-break ordering; no dense pairwise required |
| REQ-GEN-009 | `knn-topology-regroup` | `knnBasePool`, `coneSectorCount` | `knnSelectedBySector:struct/topology` | Regroup 36-sector pool to factor-of-36 sector count; preserve spiral/depth ordering. | `coneSectorCount` | sector count in allowed factors; deterministic |
| REQ-GEN-010 | `speed-alpha-table` | `modeTable`, `speedSeries`, `yearSpan` | `annualGlobals:struct/dataset`, `modeSpeedMps:float[]/dataset`, `modeAlpha:float[]/dataset` | Yearly equation; `Vmax`; `alpha=atan(sqrt((Vmax/V)^2-1))`; inactive sentinel negative. | dataset | alpha finite or sentinel; road clamp rules |
| REQ-GEN-011 | `edge-transport-atlas` | `networkEdges`, `modeTable`, `cityNedToEcef` | `edgeAtlasStatic:struct/dataset`, `edgeRangesByCity:struct/dataset` | Build compact terrestrial/aerial edge atlas with year bounds, mode, azimuth/theta precomputed where contract allows. | dataset | valid edge refs; year bounds normalized |
| REQ-GEN-012 | `border-raycast-tpays` | `cityNedToEcef`, `contourPoints`, `contourMeta`, `azimuthSampleCount` | `tPaysRadians:float[]/dataset-or-topology` | For each city/azimuth intersect great-circle plane with relevant contour edges; keep nearest valid side; +inf when none. | dataset/contours/azimuth count (per contract) | angle in [0,pi]+inf; azimuth-side validity |
| REQ-GEN-013 | `cone-topology` | `cityCount`, `azimuthSampleCount` | `coneIndexBuffer:uint32/topology`, `coneBaseUv:float2[]/topology` | Build shared cone ring topology/index pattern. | azimuth sample count | index bounds valid |
| REQ-GEN-014 | `raw-cones` | `cityNedToEcef`, `knnSelectedBySector`, `annualGlobals/modeAlpha`, `edgeAtlasStatic`, `coneLengthMeters`, `year`, `attenuation` | `rawConeRimEcef:vec4[]/annual-or-on-demand`, `coneAlphaByRay:float[]/annual-or-on-demand` | Select active terrestrial alpha by azimuth with smoothstep; compute rim via NED direction and NED->ECEF matrix. | year, k/sector selection, attenuation, dataset | finite coords; alpha >= 0 |
| REQ-GEN-015 | `cone-intersections-exhaustive` | `rawConeRimEcef`, `knnSelectedBySector`, `kSelectedNeighbor` | `tConesMeters:float[]/on-demand` | Reference exhaustive neighbor-face intersection test; keep nearest valid hit per ray. | raw cones, k, neighbor set | parity reference; deterministic tie-break |
| REQ-GEN-016 | `cone-intersections-o7` | same as REQ-GEN-015 | `tConesMeters:float[]/on-demand` | Optimized direct-addressing: map ray to neighbor local azimuth, test addressed face + adjacent faces (+epsilon). Same contract as exhaustive. | raw cones, k, neighbor set | must match exhaustive within tolerance; fallback allowed by config |
| REQ-GEN-017 | `final-cone-geometry` | `rawConeRimEcef`, `coneAlphaByRay`, `tConesMeters`, `tPaysRadians`, `restrictionMode`, `projectionParams` | `coneVertices:buffer/on-demand`, `coneMeta:buffer/on-demand` | Apply restriction (`raw/cones/countries/both`) with `VI=R*sin(tPays)/cos(tPays-alpha)` rule; project final geometry. | year-driven inputs, restriction, projection, tPays/tCones | no NaN; restriction semantics exact |
| REQ-GEN-018 | `curve-base-controls` | `edgeAtlasStatic`, `cityNedToEcef` | `curveBaseControls:struct/dataset` | Compute base Bezier controls (A,B,P0_hat,Q0_hat) from edge geometry. | dataset | finite controls; deterministic |
| REQ-GEN-019 | `curve-height-precompute` | `edgeAtlasStatic`, `annualGlobals`, `modeSpeedMps`, `yearSpan` | `curveHeightByEdgeYear:float[]/dataset` | Compute `speedRatio`, `L_target=theta*R*speedRatio`; solve `h` so Bezier arc length matches `L_target` (Gauss-Legendre + secant/bisection). | dataset/year tables | `h==0` when `sr<=1`; convergence within tolerance |
| REQ-GEN-020 | `curve-topology` | `maxCurves`, `pointsPerCurve`, `radialSegments` | `curveIndexBuffer:uint32/topology`, `curveUv:float2[]/topology` | Build curve/tube topology and stable sample layout. | curve topology params | index bounds valid |
| REQ-GEN-021 | `annual-curve-geometry` | `curveBaseControls`, `curveHeightByEdgeYear`, `edgeAtlasStatic`, `year`, `projectionParams` | `curveVertices:buffer/on-demand`, `activeCurveCount:uint32/on-demand` | Evaluate Bezier with solved `h`; build centerline/tube; project; compact active curves. | year/projection/curve params | active count correct; finite vertices |
| REQ-GEN-022 | `country-extrusion-projection` | `countryMeshTopology`, `extrusion`, `projectionParams` | `countryVertices:buffer/on-demand` | Apply extrusion and projection to country mesh. | extrusion/projection/topology | topology preserved; finite vertices |
| REQ-GEN-023 | `query-index-runtime` | `preparedData`, `enrichmentIndex`, published annual context | `queryIndex:struct/runtime`, `inspectionViews:struct/runtime` | Build searchable/indexed views for UI query/inspection (worker). | dataset/year/filter requests | no stale publish; deterministic filtering |
| REQ-GEN-024 | generator package layout (all generators) | manifest file in folder | `index.ts` entry point + shaders/ | Each generator is a folder `<generator-id>/` with one manifest (JSON/YAML/TOML), a uniform `index.ts` entry point exporting manifest + lifecycle factory, and profile shaders when `kind` is `gpu`/`hybrid`. | folder structure/manifest change | one manifest per folder; entry point matches `ownerModule`; shaders inside folder; undeclared resources rejected |

## 11. Diagrams

### 11.1 Use cases

```mermaid
flowchart LR
  User[User]
  Dev[Test/Benchmark Operator]
  Core[Core Orchestrator]
  Scene[Scene Adapter\nBabylon/Three]
  Worker[Dataset/Query Worker]

  User -->|Load dataset + profile| Core
  User -->|Change year/projection/params| Core
  User -->|Search/select/focus city| Core
  User -->|Inspect city details| Core
  Core --> Worker
  Core --> Scene
  Dev -->|Run parity/benchmark tests| Core
  Dev -->|Run visual manual checks| Scene
```

### 11.2 Class diagram (high-level)

```mermaid
classDiagram
  class CoreSession {
    +create(config)
    +loadDataset(source)
    +replaceDataset(source)
    +updateModelParams(p)
    +updateSceneParams(p)
    +setActiveYear(y)
    +selectCity(id)
    +focusCity(id)
    +searchCities(q)
    +getCityInspection(id)
    +dispose()
  }

  class Orchestrator {
    -activeProfile
    -dag
    -resourceRegistry
    -dirtySet
    +schedule(event)
    +runReplay()
    +publishOutputs()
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

  CoreSession --> Orchestrator
  Orchestrator --> GeneratorManifest
  Orchestrator --> Generator
  Orchestrator --> ResourceRegistry
  CoreSession --> QueryWorker
  SceneAdapter --> CoreSession : reads published state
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
| REQ-ORCH-001..009 | `tests/orchestrator/dag.test.ts`, `tests/orchestrator/replay.test.ts` | L2-ORCH-SKELETON, L3-REPLAY |
| REQ-ORCH-010..011 | manifest discovery/init-order and failure tests | L11-GEN-PACKAGES |
| REQ-GEN-001..003 | generator unit tests + fixtures | L4-CSV, L5-VALIDATION, L6-PREPARED |
| REQ-GEN-004..006 | geometry generator unit tests | L8-GEO |
| REQ-GEN-007..008 | city matrix/KNN unit tests | L9-STATIC-CITY |
| REQ-GEN-009..017 | cone/KNN unit + parity tests + O7 benchmark | L12-CONE-BASE..L15-CONE-PARITY-BENCH |
| REQ-GEN-018..022 | curve/country parity + visual checks | L16-CURVES, L17-COUNTRIES |
| REQ-GEN-023 | query worker tests | L23-QUERY |
| REQ-GEN-024 | generator package layout/discovery fixture tests | L11-GEN-PACKAGES |
| REQ-GPU | runtime capability/fallback/memory tests | L18-WEBGPU, L19-WEBGL2, L20-ZERO-COPY, L25-PARITY |
| REQ-UI/QUERY | Playwright E2E + query worker tests | L22-UI-SHELL, L23-QUERY, L24-E2E |
| REQ-TEST (global) | benchmark harness + manual visual notebook run | L25-PARITY..L28-DOCS |
