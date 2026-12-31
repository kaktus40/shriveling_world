# Developer guide

> **New to the project?** Start with [`docs/gpgpu-first/generators-visual-guide.md`](docs/gpgpu-first/generators-visual-guide.md) for a self-contained visual explanation (diagrams, inputs/outputs, formulas) of all 23 compute generators, or run `npm run docs:tsdoc:view` to generate and browse the full HTML API reference (`dist/docs/` on GitHub Pages).

## Status (`L15-CURVES` complete)

The repository is restarting on the generator package architecture:

- **`L1-CONTRACTS` (complete)**: `src/contracts/` defines the pure TypeScript and Valibot contract surface (`constants.ts`, `errors.ts`, `events.ts`, `manifest.ts`, `session.ts`, `index.ts`) with 100% test coverage in `tests/core/contracts.test.ts` and atomic `it.todo` placeholders for every `REQ-*` across `tests/core|data|orchestrator|gpu|ui/*.test.ts`.
- **`L2-CORE-SESSION` (complete)**: `src/core/orchestrator/` implements `createShrivelingCore`, `manifest.json` folder discovery, bidirectional DAG validation, `ResourceRegistry`, `gpuFramework` binding reservation, and `CoreOrchestrator` (`init` in DAG order, reverse `dispose` on failure or teardown), verified by `tests/orchestrator/*.test.ts`.
- **`L3-REPLAY` (complete)**: `src/core/orchestrator/replay.ts` implements `computeDirtySubgraph`, `executeReplaySubgraph` (staged atomic publication with rollback on error), and `ReplayScheduler` (10-frame coalescing + single in-flight GPU replay gate), wired into `CoreOrchestrator` with view-only isolation (`tests/orchestrator/replay.test.ts`).
- **`L4-CSV` (complete)**: `src/core/data/csv-parser.ts` implements Papa Parse ingestion, delimiter/dialect detection (`DATASET_AMBIGUOUS_DIALECT` + explicit override), ragged-row/header diagnostics (`file`, `line`, `column`, `value`), and dataset CSV classification (`cities` with optional `radius`, `transportModes`, `transportModeSpeeds`, `transportNetwork`, and `cityCode` enrichments), verified on `datasets/19` in `tests/data/csv-parse.test.ts`.
- **`L5-VALIDATION` (complete)**: `src/core/data/validation.ts` enforces strict int32 `cityCode` uniqueness, coordinate/speed bounds, unique case-insensitive terrestrial `road` mode, duplicate speed-year rejection, and referential integrity across network, speeds, and enrichments (`tests/data/validation.test.ts`).
- **`L6-PREPARED` (complete)**: `src/core/data/preparation.ts` and `src/core/data/enrichment-index.ts` build deterministic SoA `PreparedDataset` typed arrays, yearly speed interpolation/extrapolation (`createSpeedInterpolator`), CSR enrichment lookup (`buildEnrichmentIndex`), and raw CSV release (`retainedRawCsvBytes === 0`).
- **`L7-WORKER-DATASET` (complete)**: `src/workers/` implements the two-phase (`validate` -> `prepare`) non-cancellable dataset worker boundary with `Transferable` typed-array buffers, inactivity timeout release, `DatasetController`, and browser module Worker E2E verification (`tests/integration/dataset-*.test.ts`, `tests/e2e/dataset-load.spec.ts`).
- **`L8-GEO` (complete)**: `src/geometry/spherical.ts` and the generator folders `src/compute/generators/contour-nvectors/`, `city-contour-index/`, and `country-tessellation/` implement GeoJSON ring normalization, optional micro-segment simplification, great-circle densification, spherical-cap + winding point-in-ring, and Delaunator tessellation with hole exclusion (`tests/generators/*.test.ts`).
- **`L9-STATIC-CITY` (complete)**: `src/compute/generators/static-city-matrices/` builds column-major `NED->ECEF` `Float64Array` (`stride 16`, `z = sin(lat)`, `north x east = down`, `R = 6,371,000 m`), and `src/compute/generators/cone-length-knn-base/` streams city pairs (Option A, no persistent `C^2` table) to compute `coneLengthMeters` and the 36-sector spiral `knnBasePool` (`neighborLimit = min(C - 1, 100)`, ascending `uint32` azimuth quantization, deterministic `(distanceRadians, azimuthBits, destIndex)` tie-breaking, WGSL/GLSL shaders verified on Chromium).
- **`L17-WEBGPU` & `L18-WEBGL2` (complete, moved before `L10`)**: `src/compute/gpuFramework/` implements both `webgpu` (cached compute pipelines, explicit `GPUBindGroupLayout`, pre-allocated `GPUBindGroup`s with 0 `run()` allocations, 64-thread workgroups, mode-gated readback, compute-only timing) and `webgl2` (transform feedback + `RGBA32F` texture buffers, program cache, pre-allocated VAOs/TFs, mode-gated `getBufferSubData`/`readPixels` readback, compute-only timing).
- **`L10-ANNUAL-TABLES` (complete)**: `src/compute/generators/speed-alpha-table/` (`annualGlobals`, `modeSpeedMps`, `modeAlpha` with `< 0` inactive sentinel and road clamping), `src/compute/generators/edge-transport-atlas/` (static city-ordered terrestrial bidirectional atlas + curve atlas), and `src/compute/generators/border-raycast-tpays/` (`N = 360` great-circle raycast in `dataset` scope, `360/N` subsampling, WGSL/GLSL shaders verified on Chromium).
- **`L11-CONE-BASE` (complete)**: `src/compute/generators/knn-topology-regroup/` (factor-of-36 re-binning preserving spiral order), `cone-topology/` (`coneIndexBuffer` + `coneBaseUv`), `raw-cones/` (circular scan on `edgeAtlasStatic` with `attenuationRadians` road clamping + smoothstep, plus `coneShapeMode: "deformed" | "road-only"`), `cone-geometry/` (`VI` border intersection rule + restriction modes -> `coneFinalEcef` + `coneUvs`), `cone-seam-stitch/` (`REQ-GEN-026`, 3D triple-junction vertex insertion eliminating triangular facet gaps), and `cone-projection/` (projection-only `mix(projStart, projEnd, percent/100)` -> `coneVertices`, preserving UVs).
- **`L12-CONE-EXHAUSTIVE` (complete)**: `src/compute/generators/cone-intersections-exhaustive/` implements the canonical Möller-Trumbore reference (`mollerTrumboreIntersect` + `computeConeIntersectionsExhaustive`, WGSL/GLSL shaders verified on Chromium WebGPU).
- **`L13-CONE-O7` (complete)**: `src/compute/generators/cone-intersections-o7/` implements exact 2D horizontal-disk (`r_2d <= L`) `[tEnter, tExit]` azimuth-arc culling (`cross2d`-oriented) in neighbor local NED, guaranteeing 0-mismatch parity with `cone-intersections-exhaustive` even on irregular `alpha` (`0..89.8 deg`) while testing ~20% of triangles at `N = 360`.
- **`L14-CONE-PARITY-BENCH` (complete)**: `src/compute/benchmarks/cone-parity-bench.ts` implements the parity-first + timing benchmark harness (`runConeParityBenchmark`, `compareConeIntersections`, `buildSyntheticIrregularConeScenario`) verified on Node CPU oracle (`tests/gpu/cone-parity-bench.test.ts`) and Chromium WebGPU + WebGL2 (`tests/e2e/cone-parity-bench.spec.ts`), confirming `keep-o7` with 0 mismatches.
- **`L15-CURVES` (complete)**: `src/compute/generators/curve-base-controls/` (`A_unit, B_unit, P0_hat, Q0_hat`), `curve-height-precompute/` (5-pt Gauss-Legendre + 50-iter secant `10 m` tol), `curve-topology/` (Bernstein weights + polyline/ribbon/tube indices, no UVs for polylines), `curve-geometry/` (active compaction + Bezier evaluation), `terrestrial-arcs/` (`REQ-GEN-025` deduplicated V-shaped broken or smooth arches in ECEF for active terrestrial modes faster than `Road`), `terrestrial-corridor-surface/` (`REQ-GEN-027` volumetric *Saddles* descending onto `road-only` cones across `smooth`/`ogive`/`angular`/`far-cone` profiles with `coneFacetCount` transverse resolution, angular city-node transitions, and cone-intersection clamping), and `curve-projection/` (projection-only emission, including `arcThickness` `1..50` `100 m` radius tubes with `coneFacetCount / 3` radial segments and matching endpoint spheres). Three.js and Babylon.js renderers are dynamically imported in `viewport-runtime.ts`.
- Next lot: `L16-COUNTRIES` (`country-extrusion/`, `country-projection/`).

### `src/core/orchestrator/` (zero-prerequisite overview)

1. [`src/core/orchestrator/manifest-loader.ts`](src/core/orchestrator/manifest-loader.ts): scans generator folders (`src/compute/generators/<id>/` in `production`, or explicit folders/relative URLs in `test`/`debug`), parses `manifest.json` with Valibot, and loads `index.ts` (verifying `manifest.id` consistency).
2. [`src/core/orchestrator/dag.ts`](src/core/orchestrator/dag.ts): validates unique IDs/producers, checks bidirectional producer-output vs consumer-input type & location compatibility, enforces `production` source-to-sink coverage and `test`/`debug` non-isolation (`> 2` generators), and sorts topologically with lexicographic tie-breaking.
3. [`src/core/orchestrator/resource-registry.ts`](src/core/orchestrator/resource-registry.ts): tracks named resources, increments handle versions atomically on `publish()`, and releases payloads by `DataScope`.
4. [`src/compute/gpuFramework/index.ts`](src/compute/gpuFramework/index.ts), [`webgpu/index.ts`](src/compute/gpuFramework/webgpu/index.ts), & [`webgl2/index.ts`](src/compute/gpuFramework/webgl2/index.ts): profile-bound `gpuFramework` service injected into each orchestrator.
5. [`src/core/orchestrator/orchestrator.ts`](src/core/orchestrator/orchestrator.ts) & [`src/core/orchestrator/index.ts`](src/core/orchestrator/index.ts): `createShrivelingCore().createOrchestrator()` runs `init(context)` in DAG order (rolling back via reverse `dispose()` if any `init` fails) and supports multiple independent orchestrator instances on one page.
6. [`src/core/orchestrator/replay.ts`](src/core/orchestrator/replay.ts): `computeDirtySubgraph()` finds the minimal topologically ordered dirty subgraph, `executeReplaySubgraph()` stages outputs and publishes them atomically only if all dirty generators succeed, and `ReplayScheduler` coalesces changes over 10 frames with a single in-flight replay gate.

### `src/contracts/` (zero-prerequisite overview)

If you are new to this codebase, start with `src/contracts/`:

1. [`src/contracts/constants.ts`](src/contracts/constants.ts): canonical enums (`COMPUTE_PROFILES`, `EXECUTION_MODES`, `DATA_SCOPES`, `CORE_ERROR_CODES`) and domain invariants (`MAX_NEIGHBOR_LIMIT = 100`, `TPAYS_AZIMUTH_SAMPLE_COUNT = 360`, `isAllowedConeSectorCount` for factors of 36).
2. [`src/contracts/errors.ts`](src/contracts/errors.ts): `CoreError`, `CsvDiagnostic` (file, line, column, value), and `isCoreError`.
3. [`src/contracts/events.ts`](src/contracts/events.ts): discriminated union `CoreEvent` (`dataset`, `runtime`, `replay`, `selection`, `query`, `error`).
4. [`src/contracts/manifest.ts`](src/contracts/manifest.ts): Valibot schema `generatorManifestSchema` and `parseGeneratorManifest()` validating every generator's `manifest.json` (kebab-case `id`, inputs/outputs, bindings, scope, size policy, numeric precision/units, validation rules).
5. [`src/contracts/session.ts`](src/contracts/session.ts): `ShrivelingCore.createOrchestrator()`, `Orchestrator.loadDataset()`, `ModelParameters`, `SceneParameters`, `ProjectionConfig`, `CityQueryRequest/Result`, `CityInspection`, `GpuFrameworkService`, and `Generator` (`init`/`run`/`dispose`).

## Target architecture and module boundaries

```text
src/
  contracts/  L1 TypeScript/Valibot contracts (no runtime logic)
  core/
    data/         CSV ingestion, validation, preparedData, speed equation, enrichment index, dataset controller
    orchestrator/ manifest discovery, profile-bound DAG, resources, coalescing, atomic replay
  workers/      dataset worker handler/client/transports, browser module Worker entry
  compute/    ordered catalogue, shared readers, and generator folders
    generators/<generator-id>/
      manifest.json  capability manifest (inputs/outputs/deps/bindings)
      index.ts                 uniform entry point: manifest + lifecycle factory
      generator.ts             shared/CPU implementation (when present)
      shaders/                 webgpu.wgsl / webgl2.* for gpu/hybrid generators
  geometry/   spherical/geo utilities and Delaunator-backed helpers
  scene/
    babylon/  Babylon.js adapter
    three/    Three.js adapter
  main.ts     minimal static entry (first UI/shell lot)
```

Dependency direction:

```text
UI / Vue -> application orchestration -> core contracts -> domain/compute
-> workers or GPU profiles -> Babylon.js / Three.js adapters
```

`src/core/`, `src/contracts/`, `src/compute/`, and `src/geometry/` must never
import Vue, DOM, or a renderer. Renderer adapters consume published outputs
only and never perform scientific computation. Scene coordinate conversion
belongs at the adapter boundary, never inside domain generators.

### `src/core/data/` (zero-prerequisite overview)

1. [`src/core/data/csv-parser.ts`](src/core/data/csv-parser.ts): `parseCsvText()` strips UTF-8 BOM, samples the first 10 non-empty lines in `O(1)` memory to detect delimiters (throwing `DATASET_AMBIGUOUS_DIALECT` when multiple delimiters produce consistent multi-column rows unless `CsvDialectOverride` is given), parses via Papa Parse, and rejects ragged rows with exact `file`, `line`, `column`, and `value` diagnostics. `classifyDatasetCsvs()` routes required domain CSVs (`cities`, `transportModes`, `transportModeSpeeds`, `transportNetwork`) and optional `cityCode`-indexed enrichment CSVs.
2. [`src/core/data/validation.ts`](src/core/data/validation.ts): `validateDataset()` validates every cell without silent coercion (`parseStrictInt32` for IDs/years, `[-90, 90]` / `[-180, 180]` coordinates, `speedKPH > 0`, unique terrestrial `road`, no duplicate `(mode, year)` speeds or enrichment keys, and valid city/mode references).
3. [`src/core/data/preparation.ts`](src/core/data/preparation.ts): `prepareDataset()` sorts cities by `cityCode` ascending and modes by `code` ascending, converts coordinates to radians and speeds via `kphToMps()`, defaults empty `eYearEnd` to `lastYear`, builds deterministic SoA typed arrays, provides `createSpeedInterpolator()` (binary search + historical hold/linear extrapolation), and releases raw CSV inputs (`retainedRawCsvBytes === 0`) unless debug retention is enabled.
4. [`src/core/data/enrichment-index.ts`](src/core/data/enrichment-index.ts): `buildEnrichmentIndex()` sorts optional enrichment tables by filename and indexes rows into compact CSR `Uint32Array` offsets/counts per dense `cityIndex` (`getCityEnrichmentRows()`).

### `src/workers/` (zero-prerequisite overview)

1. [`src/workers/dataset-worker.ts`](src/workers/dataset-worker.ts): `createDatasetWorkerHandler()` runs `validate` (`classify` -> `parse` -> `validate`) and `prepare` (`prepare` -> `enrichment`), emits per-phase progress, collects `Transferable` `ArrayBuffer`s (`collectDatasetTransferables()`), and clears pending raw CSV data on completion, `discard`, or inactivity timeout (`30 s` default).
2. [`src/workers/dataset-client.ts`](src/workers/dataset-client.ts): `createDatasetController()` enforces non-cancellable loading (`RUNTIME_FAILURE` on concurrent requests), keeps the previous scene visible until `validate` succeeds, calls `onClearScene()` before `prepare`, and publishes atomically on success (leaving `published = null` and `status = "error"` on post-validation `prepare` failure).
3. [`src/workers/dataset.worker.ts`](src/workers/dataset.worker.ts), [`src/workers/query.worker.ts`](src/workers/query.worker.ts), [`src/workers/query-client.ts`](src/workers/query-client.ts), & [`src/workers/smoke-hook.ts`](src/workers/smoke-hook.ts): browser module Workers (`dataset` + `query` with 250 ms debounce and latest-request-wins stale suppression) and `VITE_ENABLE_SMOKE_HOOK=true` E2E test hook.

### `src/geometry/` & `L8-GEO` generators (zero-prerequisite overview)

1. [`src/geometry/spherical.ts`](src/geometry/spherical.ts): uses the canonical ECEF frame (`z = sin(lat)`), provides `openGeoJsonRing()`, `simplifyMicroSegments()`, `densifySphericalRing()`, `buildContourNVectors()`, `computeCityContourIndexes()` (with spherical-cap prefilter and tangent-basis reuse), and `tessellateContours()` (azimuthal equidistant projection + `Delaunator` + hole/exterior centroid filtering).
2. `src/compute/generators/{contour-nvectors,city-contour-index,country-tessellation}/`: self-contained generator folders with `manifest.json` and uniform `index.ts` entry points wired into the DAG. Country UVs are computed once during `country-tessellation`.
3. `src/compute/generators/{country-extrusion,country-projection}/`: two-stage `REQ-GEN-022` GPU pipeline (`webgpu.wgsl` + `webgl2.frag`) splitting extrusion height application from projection-only blending (`globe` / `equirectangular`) without altering UVs.

## Generator package rules (normative)

- Every generator is a folder `src/compute/generators/<generator-id>/`.
- Each folder has one `manifest.json` file.
- The manifest is the single source of truth for inputs, outputs, dependencies,
  bindings, scopes, size policy, numeric precision/units/tolerances, triggers,
  validation, and debug hooks.
- Every folder has the same entry point `index.ts`, exporting the manifest and
  a factory that creates a `Generator` (`init(context)`, `run()`, `dispose()`).
- GPU and hybrid generators keep their shaders inside the folder (`shaders/`),
  loaded only through the injected `gpuFramework` service.
- On `ShrivelingCore`/session creation, the core discovers all generator
  folders, validates manifests, builds the DAG, then instantiates generators
  and calls `init(context)` in DAG topological order (lexicographic ID
  tie-break) before any `run()`. An `init` failure disposes initialized
  generators in reverse order and fails creation. Session disposal uses reverse
  initialization order.
- `ownerModule` points to `src/compute/generators/<id>/index.ts`.

## Data flow and lifecycle

```mermaid
flowchart LR
  CSV[datasets/ CSV + GeoJSON] --> Worker[Dataset worker\nparse/validate/prepare]
  Worker --> Prepared[preparedData\ncompact + indexed]
  Prepared --> Orch[Core orchestrator\nprofile-bound DAG]
  Orch --> gpuFramework[gpuFramework\nWebGPU or WebGL2]
  Orch --> Published[Published output handles]
  Published --> Adapters[Babylon / Three adapters]
  Published --> UI[Read-only getters/facades\nsearch/select/inspect]
```

- One operational dataset; no `datasetVersion`. Dataset replacement clears old
  scene resources after structural validation succeeds.
- Raw CSV text is released after successful preparation unless debug retention
  is explicitly enabled.
- Dataset loading is not cancellable; failures produce explicit error states
  with no silent partial publication.
- Profile (`webgpu` | `webgl2`) is chosen when the orchestrator is
  created; changing profile creates a new orchestrator and `gpuFramework`.
- Model/scene changes coalesce for 10 frames (with a single in-flight GPU replay
  gate); query worker debounces 250 ms.
- No global memory snapshot copies: published output references/handles are
  switched atomically; read-only facades query compact prepared structures
  (e.g. `city.transportNet(year)`).
- `src/compute/benchmarks/perf-5000-bench.ts` (`L25-PERF`, `B2` `DS-PERF-5000` seed 42, 5,000 cities, 17,500 edges, 131 years) benchmarks cold start + warmup + 5 measured runs on WebGPU (`49.0 ms` median, `241.6 ms` cold) and WebGL2 (`44.3 ms` median, `108.4 ms` cold) in Chromium (`tests/e2e/perf-5000.spec.ts`), emitting a JSON report with `perGeneratorMedianMs` (`static-city-frames` + `cone-intersections-o7`). The per-generator performance report is published in `docs/gpgpu-first/automated-test-notebook.md` and included in the online TypeDoc site (`dist/docs/` via `npm run build:pages`).
- `src/compute/benchmarks/parity-20-campaign.ts` (`L24-PARITY`, `B1` `DS-PARITY-20` seed 42, 10 evenly distributed years) runs and times the full 20-city pipeline on CPU oracle (`tests/gpu/parity-20-campaign.test.ts`) and on WebGPU + WebGL2 in Chromium (`tests/e2e/parity-20.spec.ts`).
- `src/ui/shell-state.ts` & `src/App.vue` (`L21-UI-SHELL` + `L23-E2E`, `REQ-UI-001`..`007`) provide the Vue 3 UI shell wired to `dataset.worker.ts` and `query.worker.ts`: explicit dataset/profile/renderer selection (no autoload), custom CSV upload, loading phases, grouped CSV diagnostics (`file`/`line`/`column`/`value`) preserving the previous valid dataset on error, lenient-mode `validationWarnings` exportable via `formatValidationReportTxt` (`<dataset>-validation-report.txt`), bounded model/scene controls (`coneSectorCount` snapped to factors of 36, `kSelectedNeighbor` default `36`, `coneRestrictionMode` default `"countries-and-cones"`, `countryExtrusion` `0..90` % of `EARTH_RADIUS_METERS`, `zCoeff` `0.05..20` in store / `0.05..10` in UI, `curveShape` `"smooth"|"broken"`, `useConeTexture`, `coneColor`, `curveColor`, and `transport-modes-panel` showing per-year `Vmax`, `Vroad`, active/inactive modes, and per-mode color pickers), debounced search (`250 ms`), hover tooltip without camera move, persistent city selection with explicit camera focus (`framePoint` projected in both globe and 2D/blended modes), and `src/ui/AngleProtractor.vue` (draggable, rotatable, proportionally scalable cone-angle protractor with adjustable `α`).
- `src/ui/viewport-runtime.ts` passes per-mode `[minYear, maxYear]` `activeYearsByMode` bounds from `prepared.modeSpeedSeries` into `computeSpeedAlphaTable` so future/inactive modes (e.g. `Rocket` in `World_1M`) do not skew `Vmax` on earlier years, and aligns cone UVs 1-to-1 with apex+rim vertices (`packUnprojectedConeUvs`, `C * (N + 1) * 2`) so strict WebGL2 drivers (Firefox/Mesa) draw cones cleanly.
- `src/ui/export-geometry.ts` scales exported `.glb` and `.zip` (OBJ) coordinates by `EXPORT_SCENE_SCALE = 100 / EARTH_RADIUS_METERS` (`R = 100` units) for Blender viewport compatibility.
- `src/scene/` (`adapter.ts`, `zero-copy.ts`, `babylon/index.ts`, `three/index.ts`) consumes published `countries`, `cones`, and `curves` outputs only, performs ECEF `(x, y, z)` -> Y-up `(x, z, -y)` conversion at the renderer boundary via `ecefToSceneCoords()`, uses `babylonScene.useRightHandedSystem = true` and `wheelDeltaPercentage = 0.05` in Babylon.js so coordinates and zoom match Three.js, applies the historical white-background palette (`0xffffff` background, `#ebdede` cones/countries, `#1000ff` curves, `#ef4444` cities), attaches picking metadata, and never performs scientific calculations.
- Zero-copy GPU-to-renderer sharing (`src/scene/zero-copy.ts`, `REQ-GPU-004`) is probed per `(renderer, profile)`:
  - `babylon` + `webgpu`: zero-copy when `GPUDevice` is shared; staged fallback otherwise.
  - `babylon` + `webgl2` & `three` + `webgl2`: zero-copy when `WebGL2RenderingContext` is shared; staged fallback otherwise.
  - `three` + `webgpu`: zero-copy only with `WebGPURenderer` sharing `GPUDevice`; `THREE.WebGLRenderer` uses documented cross-API fallback.
- No production GPU readback for render data; test/debug readback only.

## TDD and coverage conventions

- One atomic REQ-traceable test minimum per `REQ-*` (level U/I/E2E/B/M as
  appropriate), grouped in `tests/core|data|orchestrator|gpu|ui/*.test.ts`
  with `describe("REQ-...")`.
- Start each lot's tests RED (failing assertion) before implementation, then
  GREEN.
- Coverage: `npm run test:coverage` uses Vitest v8, with a 100% threshold on
  `src/contracts/**/*.ts` for L1; `src/core/**/*.ts` and worker protocol
  primitives are reported without a blocking global threshold until the runtime
  exists, then must not regress without justification.
- Benchmark fixtures are generated locally and are not published with the
  static site.

## Commands

```bash
npm install
npm run dev
npm run check            # typecheck + Biome lint + Vitest
npm run typecheck
npm run lint
npm test
npm run test:coverage
npm run test:e2e
npm run bench:browser    # Real browser B1/B2/B3 benchmarks (BENCH_BROWSER=chromium|firefox)
npm run build            # prepare:datasets + vite build
npm run build:pages      # VITE_BASE_PATH=/<repo>/ npm run build:pages
npm run prepare:datasets
```

The `datasets/` source folder is preserved. `npm run prepare:datasets` creates
`public/datasets/raw/` (raw files) and `public/datasets/legacy/` (zipped blobs
matching the historical format) plus `datasets.json`; generated Git output is
ignored.

## Recent interactive & compute additions (Lots 5A–6)

- **Temporal animation (`src/ui/year-animation.ts`, `src/ui/YearBadge.vue`)**: top-bar Play/Pause (`1x`/`2x`/`5x` years/s) synchronized with a draggable/resizable semi-transparent year badge.
- **Publication export & presets (`src/ui/png-exporter.ts`, `src/ui/article-preset.ts`)**: `1x`/`2x`/`4x` PNG capture with optional HUD overlays and `CC-BY — Software: F. Abdou | Data: A. L'Hostis` attribution, plus `.json` article presets (`ArticlePresetV1`) storing controls, HUD state, and exact camera snapshot.
- **Cone opacity & saddle occlusion masking (`src/compute/generators/terrestrial-corridor-surface/generator.ts`, projection shaders)**: `coneOpacity` (`0.2..1.0`) with `a_saddleMask` discarding cone fragments occluded beneath active saddles.
- **Visual 2D cross-section (`src/ui/cross-section.ts`, `src/ui/CrossSection2D.vue`)**: direct 2-city picking on the 3D canvas rendering an interactive SVG vertical profile of cone slopes and active terrestrial links.
- **ETG-preserving MDS anamorphosis (`src/compute/generators/time-space-anamorphosis/`)**: pins `SMax`-connected cities, displaces unpinned cities via spherical MDS (`anamorphosisPercent` `0..100%`), and recomputes directional cone slopes `alpha'(i, theta)` to preserve 3D ETG segment lengths.
- **Radio-group generator variants (`variantGroup`, `REQ-ORCH-013`)**: manifests producing the same discriminated resource (e.g. `cone-intersections-o7` vs `cone-intersections-exhaustive` for `tConesMeters`, `time-space-anamorphosis` (`Global MDS (GTS preserving)`) vs `time-space-anamorphosis-azimuthal` (`City-Centered GTS`) for `deformedCityNedToEcef`) declare `"variantGroup": { "group", "discriminant", "label", "default?" }`. `CoreOrchestrator` exposes `getVariantGroups()` and `selectVariant(group, generatorId)`; non-selected generators are skipped on replay unless needed for a secondary non-discriminated output. *Cones & Borders* renders live radio selectors for each active `variantGroup` plus a `Compare O7 vs Exhaustive` parity/timing benchmark button.
- **GTS flat-to-steep V-fold junction (`src/compute/generators/cone-flat-junction/` & `cone-flat-junction-dual-ring/`, `REQ-GEN-030`/`031`)**: when `coneShapeMode === "fastest-terrestrial"` produces flat `0°` cones (e.g. HST cities when `Aircraft = Ignore`), `cone-intersections-o7` packs `coneAlphaByRay` into `.w` of `rawConeRimEcef` on WebGPU/WebGL2 (`gpu-o7-runner.ts`) to skip flat lids and steeper engulfed cones on GPU, and `cone-flat-junction` (Piste A, V-fold strip) vs `cone-flat-junction-dual-ring` (Piste B, unified `2*N + 1` dual-ring mesh) are executed via `gpu-flat-junction-runner.ts` (WebGPU/WebGL2 MRT with CPU fallback) and selectable/benchmarkable via `viewport-benchmarks.ts` (`Compare Piste A vs Piste B`).

## Canonical docs

- `docs/gpgpu-first/general-specification.md`
- `docs/gpgpu-first/detailed-specification.md`
- `docs/gpgpu-first/work-breakdown.md`
- `docs/gpgpu-first/automated-test-notebook.md`
- `docs/gpgpu-first/manual-visual-test-notebook.md`
