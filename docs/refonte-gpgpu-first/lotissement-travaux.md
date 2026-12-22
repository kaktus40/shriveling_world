# Work Breakdown — GPGPU-first Rebuild (TDD, blank slate)

This document replaces the legacy work plan. It is ordered by dependency:
**spec/contracts -> tests -> implementation -> validation**.

A checkbox is ticked only when implementation (if applicable), tests,
documentation, and the applicable checks (`npm run check`, `npm test`,
`npm run build`, `git diff --check`) all pass.

## Global lots

- [x] L0-DOC — Single merged general normative specification (`specification-refonte-gpgpu-first.md`) and aligned documentation index.
- [x] L0-RESET — `src/` and `tests/` removed, tooling preserved.
- [x] L0-SPEC — Numbered detailed specification (`specification-detaillee-exigences.md`) with REQ, generator contracts, diagrams, traceability.
- [x] L0-ALIGN — `README.md`, `DEVELOPER.md`, `AGENTS.md`, test notebooks, and tooling scripts aligned with the blank-slate/TDD state.
- [x] L0-TOOLING — Biome (lint/format), Valibot (manifest validation), Vitest coverage, npm scripts (`check/test/test:coverage/build:pages/prepare:datasets`), Vite base path via `VITE_BASE_PATH`, GitHub Pages workflow.

## Phase 1 — Core contracts (tests first)

- [x] L1-CONTRACTS — TypeScript contracts (`src/contracts/`: session API, typed events/errors, stable IDs/opaque handles, Valibot manifest schema) + real contract tests in `tests/core/contracts.test.ts` (100% coverage on `src/contracts`), plus one atomic `it.todo` per REQ across `tests/core|data|orchestrator|gpu|ui`.
  - Next: turn each `it.todo` into a failing assertion (RED) immediately before implementing its lot, then GREEN.
- [x] L2-ORCH-SKELETON — Orchestrator (`src/core/orchestrator/`: profile bound at creation; new orchestrator on profile change), `GpuCompute` binding point reserved, resource registry with atomic handle publication, DAG validation and minimal dirty-subgraph planning.
  - Tests: `tests/orchestrator/dag.test.ts`, `tests/orchestrator/profile.test.ts`, `tests/orchestrator/resource-registry.test.ts`, `tests/orchestrator/orchestrator.test.ts` (REQ-ORCH-001/002/003 GREEN).
- [x] L3-REPLAY — 10-frame coalescing (`ReplayScheduler`), minimal dirty-subgraph execution (`executeReplaySubgraph`) via `init(context)`/`run()`/`dispose()`, staged atomic output publication on success (staging discarded on failure), no memory snapshot copy, view-only interaction isolation.
  - Tests: `tests/orchestrator/replay.test.ts` (REQ-ORCH-004/005/007/008/009 GREEN).

## Phase 2 — Data (tests first)

- [x] L4-CSV — Canonical CSV parsing (`src/core/data/`: Papa Parse, dialect detection with explicit override, header checks, file/line/column/value diagnostics, no silent row dropping/coercion, dataset required/optional file classification).
  - Tests: `tests/data/csv-parse.test.ts` (REQ-DATA-001/002/003/004 GREEN, including real `datasets/19` bundle smoke test).
- [x] L5-VALIDATION Strict structural/referential dataset validation, no silent coercion, cityCode uniqueness and network/speed/enrichment reference checks.
  - Tests: `tests/data/validation.test.ts` (REQ-DATA-005/003/006/007 GREEN).
- [x] L6-PREPARED — Deterministic compact `preparedData`, yearly speed equation, enrichment index, raw CSV text release.
  - Implementation: `src/core/data/prepared-data.ts`, `speed-equation.ts`, `enrichment-index.ts`, shared `parse-values.ts`; 100% function coverage on new modules, `core/data` 93.9% statements / 94.11% lines.
  - Tests: `tests/data/prepared-data.test.ts`, `tests/data/speed-equation.test.ts`, `tests/data/enrichment-index.test.ts` (REQ-DATA-006/007/011, REQ-GEN-003 GREEN).
- [x] L7-WORKER-DATASET — Dataset worker (parse/validate/prepare), dataset replacement (previous scene until structural validation), explicit errors.
  - Implementation: `src/workers/dataset-worker.ts` (two-phase validate/prepare handler, per-phase progress messages, transferable ArrayBuffers, 30 s pending-request timeout), `dataset-client.ts` (async client, in-process and browser transports), `dataset.worker.ts`, `smoke-hook.ts`; `src/core/data/dataset-controller.ts` (non-cancellable load/replace state machine with progress hook, ordered scene clear/publish, explicit errors); L5/L6 integer validation aligned on int32 range (`parseStrictInt32`).
  - Tests: `tests/integration/dataset-worker.test.ts` (10 tests), `tests/integration/dataset-client.test.ts` (5 tests) (REQ-DATA-008/009/010 GREEN), `tests/e2e/dataset-load.spec.ts` (1 Playwright Chromium with real module Worker GREEN).
  - Coverage: `core/data` 93.88% statements / 94.35% lines; `dataset-controller.ts` 91.52% statements / 94.33% lines; worker primitives 94.90% statements / 95.91% lines (`dataset-client.ts` 100% statements/lines; browser entry and smoke hook exercised by E2E only).
  - Follow-up optimizations applied during L8: duplicate `(transportModeCode, year)` speed rows rejected during validation diagnostics (`T-REQ-DATA-003-U09`); `DatasetController.dispose()` records scene-cleanup failures as `RUNTIME_FAILURE` without throwing (`T-REQ-DATA-009-I04`); browser smoke hook/E2E checks per-phase progress and a transferred prepared array (`firstCityCode`).

## Phase 3 — Static/geo generators (tests first, per contract)

- [x] L8-GEO — `contour-nvectors`, `city-contour-index`, `country-tessellation`.
  - Implementation: `src/geometry/sphere.ts` (unit ECEF conversion, spherical ring winding with boundary inclusion, spherical cap, angular densification), `src/compute/generators/contour-nvectors.ts` (GeoJSON Polygon/MultiPolygon ring extraction with closure handling, open-ring validation, `Float64Array` stride-4 `[x,y,z,contourIndex]` + `contourMeta`), `city-contour-index.ts` (first containing contour or -1, cap prefilter, prepared city lon/lat adapter), `country-tessellation.ts` (local azimuthal equidistant projection, offset lattice `spacing`, Delaunator, centroid-based polygon/hole filtering, unit ECEF vertices), `src/compute/resources.ts`, manifests and deterministic catalogue (`src/compute/catalog.ts`).
  - Tests: `tests/generators/contour-nvectors.test.ts` (3), `city-contour-index.test.ts` (3), `country-tessellation.test.ts` (4, including real `datasets/19` contour), `catalog.test.ts` (1); GEN-004/005/006 placeholders removed from `tests/orchestrator/generators.test.ts`.
  - Coverage (new files included in Vitest coverage): `compute/generators` 90.78% statements / 77.71% branches / 100% functions / 92.39% lines; `geometry` 84.61% statements / 90% lines; global 92.15% statements / 77.03% branches / 96% functions / 93.37% lines.
- [x] L9-STATIC-CITY — `static-city-matrices` (NED/ECEF), `cone-length-knn-base` (exhaustive scan, no mandatory dense pairwise table, deterministic spiral order).
  - Implementation: `src/geometry/sphere.ts` adds `nedBasis`; `src/compute/generators/static-city-matrices.ts` builds column-major NED->ECEF `mat4` per city (`N, E, D, summit`) in `Float64Array` stride 16; `src/compute/generators/knn-base.ts` streams exhaustive city pairs, computes `theta = acos(clamp(dot))` and local-NED azimuth, quantizes `azimuthBits` to unsigned 32-bit ascending bits, keeps best candidates per sector by `(distanceRadians, azimuthBits, destinationCityIndex)`, and emits a compact fixed-stride `cityCount x neighborLimit` spiral pool (`counts`, destination, distance, azimuth, azimuthBits, sector index) plus `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)`. Shared `cityLonLatFromPrepared` moved to `src/compute/city-lonlat.ts`; manifests and deterministic catalogue updated (`src/compute/catalog.ts`).
  - Tests: `tests/generators/static-city-matrices.test.ts` (3), `tests/generators/knn-base.test.ts` (5, including real prepared `datasets/19` run and bounded-heap/quantization edge cases), `tests/generators/catalog.test.ts` updated; GEN-007/008 placeholders removed from `tests/orchestrator/generators.test.ts`.
  - Optimizations applied from auto-critique: KNN reads matrices into flat typed-array tables and computes pair metrics inline (no per-pair result object); per-sector candidate storage uses bounded max-heaps only when sectors can overflow (`maxSectors * neighborLimit < cityCount - 1`), otherwise simple buckets; `azimuthBits` quantization is inlined; `neighborLimit = 0` still scans pairs for cone length but skips candidate storage; added tests for heap replacement/rejection, azimuth quantization boundaries, zero limit, inconsistent radii, zero basis, and sector cap. Measured on a synthetic 1024-city grid (36 sectors, 100 neighbors, 3 runs): best run improved from ~91.1 ms to ~79.8 ms (median ~97.8 ms to ~79.9 ms).
  - Coverage: `compute` 100% all; `compute/generators` 93.84% statements / 83.52% branches / 100% functions / 95.01% lines (`static-city-matrices.ts` 100% all; `knn-base.ts` 98.95% / 94.66% / 100% / 99.43%); `geometry` 85.54% / 72% / 100% / 90.66%; global 93.12% statements / 78.83% branches / 96.61% functions / 94.24% lines.
- [x] L10-ANNUAL-TABLES — `speed-alpha-table`, `edge-transport-atlas`, `border-raycast-tpays`.
  - Implementation: `src/compute/matrix-cities.ts` (shared column-major city matrix reader extracted from L9 KNN), `src/compute/generators/speed-alpha-table.ts` (yearly speed equation reuse, Road clamp for terrestrial modes, `vmaxMps`, `atan(sqrt((Vmax/V)^2 - 1))`, inactive `INACTIVE_ALPHA=-1`, year-major flat tables, `yearSpanFromPrepared`), `src/compute/generators/edge-transport-atlas.ts` (validated sorted records by `(origin, destination, mode, sourceOrder)`, uint32 `azimuthBits`, radians azimuth/theta, packed years low16/high16, `edgePairIndexes`, per-origin `offsets`/`counts`), `src/compute/generators/border-raycast-tpays.ts` (great-circle plane raycast against precomputed contour edge table, nearest valid forward-side hit in radians, `+Infinity` fallback, optional `cityContourIndex`). Resources, catalog, and exports extended in `src/compute/`.
  - Tests: `tests/generators/speed-alpha-table.test.ts` (3), `tests/generators/edge-atlas.test.ts` (3), `tests/generators/tpays.test.ts` (3, including real `datasets/19` contour), `tests/generators/catalog.test.ts` extended to 8 manifests; GEN-010/011/012 placeholders removed from `tests/orchestrator/generators.test.ts`.
  - Optimizations applied from auto-critique: shared `readMatrixCities` flat tables between KNN and raycast; reusable per-year speed buffer and lookup tables for angle samples in `border-raycast-tpays`; contour edges precomputed into flat typed arrays (A and `B-A` components) once per call; static edge atlas writes directly into typed arrays and uses a single sort pass with deterministic source-order tie-break.
  - Coverage: `compute` 100% all; `compute/generators` 95.1% statements / 88.03% branches / 100% functions / 96.37% lines (`edge-transport-atlas.ts` 100% all; `speed-alpha-table.ts` 96.22/93.75/100/98.91; `border-raycast-tpays.ts` 97.87/95.16/100/99.2; `matrix-cities.ts` 100% all); global 94.08% statements / 81.85% branches / 96.89% functions / 95.19% lines.

## Phase 4 — Generator packages and cones (exhaustive first, then O7)

- [ ] L11-GEN-PACKAGES — Migrate generators to self-contained folders and add manifest discovery/init at `ShrivelingCore` creation.
  - Target layout: `src/compute/generators/<generator-id>/manifest.json` (or `manifest.yaml`/`.yml` or `manifest.toml`), `index.ts` uniform entry point exporting the manifest and lifecycle factory (`init(context)`, `run()`, `dispose()`), optional `generator.ts`, `shaders/webgpu.wgsl` and `shaders/webgl2.*` for GPU/hybrid generators, optional `README.md`.
  - Core: manifest reader/validator (one manifest per folder in priority `manifest.json`, `manifest.yaml`/`.yml`, `manifest.toml`; Valibot validation; deterministic lexicographic folder order), DAG build on `ShrivelingCore`/session creation, generator instantiation plus `init(context)` in DAG topological order before any `run()`, reverse-order `dispose()` on init failure/session dispose, explicit `MANIFEST_INVALID`/`RUNTIME_FAILURE` errors with no partial session.
  - Migrate L8–L10 generators from flat `src/compute/generators/*.ts` files into folders (`ownerModule` becomes the folder `index.ts`), keep public APIs/tests green, add JSON/YAML/TOML manifest fixture tests, init-order/failure tests, and update catalogue/docs.
- [ ] L12-CONE-BASE — `cone-topology`, `raw-cones`, `final-cone-geometry` (restriction modes and VI rule).
- [ ] L13-CONE-EXHAUSTIVE — `cone-intersections-exhaustive` (correctness/benchmark reference).
- [ ] L14-CONE-O7 — `cone-intersections-o7` (direct face addressing + adjacent faces), same contract as exhaustive.
- [ ] L15-CONE-PARITY-BENCH — Exhaustive vs O7 benchmark harness (WebGPU/WebGL2, 20 then 5000 cities), documented decision.

## Phase 5 — Curves and countries

- [ ] L16-CURVES — `curve-base-controls`, `curve-height-precompute` (relative-speed target arc length -> control-point height `h`), `curve-topology`, `annual-curve-geometry`.
- [ ] L17-COUNTRIES — `country-extrusion-projection`.

## Phase 6 — GPU runtime / profiles / rendering

- [ ] L18-WEBGPU — WebGPU backend (`GpuCompute`, GPU resources, compute dispatch, published handles, timings where available).
- [ ] L19-WEBGL2 — WebGL2 backend (transform feedback / render-to-texture as selected per generator), same contract.
- [ ] L20-ZERO-COPY — Test zero-copy Babylon/Three sharing per profile; document fallback when unsupported.
- [ ] L21-SCENE-ADAPTERS — Babylon.js and Three.js adapters (consume published outputs only, picking metadata, no scientific computation).

## Phase 7 — UI / queryer / E2E

- [ ] L22-UI-SHELL — Vue UI (dataset/profile selection, phases, diagnostics, model/scene controls).
- [ ] L23-QUERY — Query worker (250 ms debounce, latest request wins), search/filters/inspection.
- [ ] L24-E2E — Playwright functional parity scenarios (load, year, projection, selection, dataset replacement, errors).

## Phase 8 — Final validation

- [ ] L25-PARITY — CPU/WebGL2/WebGPU parity campaign on the 20-city dataset (relevant intermediates and final outputs).
- [ ] L26-PERF — 5000-city performance campaign (WebGPU/WebGL2, 10 years, warmup, 5 runs, JSON output).
- [ ] L27-VISUAL — Manual visual notebook executed and recorded.
- [ ] L28-DOCS — README/DEVELOPER/specs/notebooks coherent; no references to removed legacy paths.

## TDD exit criteria per lot

- Atomic REQ test written (RED) before or with implementation, then GREEN.
- Nominal + edge + error cases.
- No production GPU readback.
- No scientific calculation in UI/renderer adapters.
- Coverage measured; no unexplained drop.
- Documentation and REQ traceability updated.
