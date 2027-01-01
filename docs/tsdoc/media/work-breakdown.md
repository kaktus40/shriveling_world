# Work Breakdown — GPGPU-first Rebuild (TDD, blank slate)

This document replaces the legacy work plan. It is ordered by dependency:
**spec/contracts -> tests -> implementation -> validation**.

A checkbox is ticked only when implementation (if applicable), tests,
documentation, and the applicable checks (`npm run check`, `npm test`,
`npm run build`, `git diff --check`) all pass.

Reset note (2026-12-22): all source code and tests were removed to restart on
the generator package architecture. Only documentation and tooling remain.
Every implementation lot below is unchecked and will be rebuilt in order.

## Global lots

- [x] L0-DOC — Single merged general normative specification (`general-specification.md`) and aligned documentation index.
- [x] L0-RESET — `src/` and `tests/` removed, tooling preserved.
- [x] L0-SPEC — Numbered detailed specification (`detailed-specification.md`) with REQ, generator contracts, diagrams, traceability.
- [x] L0-ALIGN — `README.md`, `DEVELOPER.md`, `AGENTS.md`, test notebooks, and tooling scripts aligned with the blank-slate/TDD state.
- [x] L0-TOOLING — Biome (lint/format), Valibot (manifest validation), Vitest coverage, npm scripts (`check/test/test:coverage/build:pages/prepare:datasets`), Vite base path via `VITE_BASE_PATH`, GitHub Pages workflow.

## Phase 1 — Core contracts, generator packages, and session

- [x] L1-CONTRACTS — TypeScript contracts (`src/contracts/`: `createOrchestrator`/`loadDataset` API, multi-instance config, execution modes `production`/`test`/`debug`, typed events/errors, stable IDs/opaque handles, Valibot manifest schema for folder manifests with bidirectional I/O declarations) + real contract tests in `tests/core/contracts.test.ts` (100% coverage on `src/contracts`), plus one atomic `it.todo` per REQ across `tests/core|data|orchestrator|gpu|ui`.
  - Manifest contract covers folder-based generators: per-folder `manifest.json` file, uniform `index.ts` entry point, and shader placement for `gpu`/`hybrid` kinds.
  - Next: turn each `it.todo` into a failing assertion (RED) immediately before implementing its lot, then GREEN.
- [x] L2-CORE-SESSION — `ShrivelingCore` (`createOrchestrator` + separate `loadDataset`, multi-instance support, scene reset/lights/textures hook) and orchestrator skeleton with generator folder discovery.
  - Discovery & modes: in `production`, scan all folders under `src/compute/generators/` and enforce source-to-sink DAG coverage; in `test`/`debug`, accept explicit generator list (folder or relative URL) and verify no isolated generator when > 2; read `manifest.json` from each folder, validate with Valibot + bidirectional producer/consumer format/storage cross-check, reject missing or invalid manifests with `MANIFEST_INVALID` and no partial session.
  - DAG: build deterministic topological order (lexicographic ID tie-break), validate cycles/missing dependencies/type mismatches/duplicate producers.
  - Lifecycle: instantiate each generator from its folder `index.ts` entry point; call `init(context)` in DAG order (passing `gpuFramework`, `mode`, and `logger` in `debug`) before any `run()` to prepare shared context; on `init` failure dispose initialized generators in reverse order and fail creation; dispose in reverse initialization order; `test` mode returns timing excluding readback.
  - Core services: profile bound at creation (new orchestrator on profile change), named resource registry with atomic handle publication, `gpuFramework` binding point reserved, minimal dirty-subgraph planning.
  - Tests: `tests/orchestrator/manifest-discovery.test.ts` (`manifest.json` fixture folders, missing/invalid manifests, bidirectional mismatch, `production` source-to-sink, `test`/`debug` relative URLs & `logger`, DAG errors, init order, init-failure reverse dispose), `tests/orchestrator/profile.test.ts`, `tests/orchestrator/resource-registry.test.ts`, `tests/orchestrator/orchestrator.test.ts` (REQ-CORE-001/002, REQ-ORCH-001/002/003/010/011/012, REQ-GEN-024 GREEN).
- [x] L3-REPLAY — 10-frame coalescing (`ReplayScheduler`) + single in-flight GPU replay gate (`onSubmittedWorkDone`/`fenceSync`), minimal dirty-subgraph execution (`executeReplaySubgraph`) via `init(context)`/`run()`/`dispose()`, staged atomic output publication on success (staging discarded on failure), no memory snapshot copy, view-only interaction isolation.
  - Tests: `tests/orchestrator/replay.test.ts` (REQ-ORCH-004/005/007/008/009 GREEN).

## Phase 2 — Data (tests first)

- [x] L4-CSV — Canonical CSV parsing (`src/core/data/`: Papa Parse, dialect detection with explicit override, header checks, file/line/column/value diagnostics, no silent row dropping/coercion, dataset required/optional file classification: `radius` optional in `cities.csv`, unique case-insensitive `road` terrestrial=1, empty `eYearEnd`=open, optional enrichment CSVs requiring only `cityCode`).
  - Tests: `tests/data/csv-parse.test.ts` (REQ-DATA-001/002/003/004 GREEN, including real `datasets/19` bundle smoke test).
- [x] L5-VALIDATION — Strict structural/referential dataset validation, no silent coercion, cityCode uniqueness and network/speed/enrichment reference checks.
  - Tests: `tests/data/validation.test.ts` (REQ-DATA-005/003/006/007 GREEN).
- [x] L6-PREPARED — Deterministic compact `preparedData`, yearly speed equation, enrichment index, raw CSV text release.
  - Tests: `tests/data/prepared-data.test.ts`, `tests/data/speed-equation.test.ts`, `tests/data/enrichment-index.test.ts` (REQ-DATA-006/007/011, REQ-GEN-003 GREEN).
- [x] L7-WORKER-DATASET — Dataset worker (parse/validate/prepare), dataset replacement (previous scene until structural validation), explicit errors.
  - Tests: `tests/integration/dataset-worker.test.ts`, `tests/integration/dataset-client.test.ts`, `tests/e2e/dataset-load.spec.ts` (REQ-DATA-008/009/010 GREEN).

## Phase 3 — Generator packages (static/geo, tests first per contract)

Every generator lot below creates one folder per generator under
`src/compute/generators/<generator-id>/` with its manifest file, uniform
`index.ts` entry point, implementation code, and shaders when applicable.

- [x] L8-GEO — Generator folders `contour-nvectors/` (with optional micro-segment simplification), `city-contour-index/`, `country-tessellation/` (REQ-GEN-004/005/006) plus shared spherical utilities in `src/geometry/`.
  - Tests: folder manifests in the DAG, `tests/generators/contour-nvectors.test.ts`, `city-contour-index.test.ts`, `country-tessellation.test.ts`, `tests/generators/catalog.test.ts`.
- [x] L9-STATIC-CITY — Generator folders `static-city-matrices/`, `cone-length-knn-base/` (REQ-GEN-007/008: Option A fused stream without persistent `C^2` table, `~2 MB` `knnBasePool`, tiled ephemeral intermediate workspace) with deterministic NED/ECEF matrices and spiral KNN base pool.
  - Tests: `tests/generators/static-city-matrices.test.ts`, `tests/generators/knn-base.test.ts`, catalog/DAG updated.
- [x] L17-WEBGPU — WebGPU backend (`gpuFramework`, pre-allocated `BindGroup`s/uniforms with 0 allocs in `run()`, contiguous `city-major` ray layout with 64-thread workgroups, shader loading from generator folders, compute dispatch, published handles, timings excluding readback in `test`). (Moved before L10 so every GPU generator lot compiles and verifies its WGSL shaders immediately.)
- [x] L18-WEBGL2 — WebGL2 backend (transform feedback / render-to-texture as selected per generator, tiled/texture strategy for `cone-length-knn-base` to avoid register spilling, pre-allocated VAOs/uniforms, shader loading from generator folders), same contract. (Moved before L10 so every GPU generator lot compiles and verifies its GLSL shaders immediately.)
- [x] L10-ANNUAL-TABLES — Generator folders `speed-alpha-table/` (inactive `< 0`), `edge-transport-atlas/` (static city-ordered atlas, no separate annual filter pass), `border-raycast-tpays/` (fixed `N = 360` at `dataset` scope, subsampled by `360/N`) (REQ-GEN-010/011/012).
  - Tests: `tests/generators/speed-alpha-table.test.ts`, `tests/generators/edge-atlas.test.ts`, `tests/generators/tpays.test.ts`, catalog/DAG updated.

## Phase 4 — Cones (exhaustive first, then O7)

- [x] L11-CONE-BASE — Generator folders `knn-topology-regroup/` (REQ-GEN-009), `cone-topology/` (REQ-GEN-013), `raw-cones/` (REQ-GEN-014, circular scan on static atlas + `coneShapeMode: "deformed" | "road-only"`), `cone-geometry/` + `cone-projection/` (REQ-GEN-017 split ECEF/UV vs projection-only), and `cone-seam-stitch/` (REQ-GEN-026 3D triple-junction seam stitching) with manifests, entry points, shader files for GPU/hybrid kinds, restriction modes, and `VI` rule.
- [x] L12-CONE-EXHAUSTIVE — Generator folder `cone-intersections-exhaustive/` (REQ-GEN-015, correctness/benchmark reference).
- [x] L13-CONE-O7 — Generator folder `cone-intersections-o7/` (REQ-GEN-016, direct face addressing + adjacent faces), same contract as exhaustive.
- [x] L14-CONE-PARITY-BENCH — Exhaustive vs O7 benchmark harness (WebGPU/WebGL2, 20 then 5000 cities), documented decision.

## Phase 5 — Curves and countries

- [x] L15-CURVES — Generator folders `curve-base-controls/`, `curve-height-precompute/` (5-pt Gauss-Legendre + 50-iter secant `10 m` tol), `curve-topology/` (Bernstein weights + polyline/ribbon/tube topology), `curve-geometry/` + `curve-projection/` (REQ-GEN-018..021 split ECEF vs projection-only), `terrestrial-arcs/` (REQ-GEN-025 V-shaped broken arches for faster-than-road terrestrial modes + `arcThickness` `100 m` tubes + endpoint spheres), and `terrestrial-corridor-surface/` (REQ-GEN-027 volumetric corridor meshes across `smooth`/`ogive`/`angular`/`far-cone` profiles).
- [x] L16-COUNTRIES — Generator folders `country-extrusion/` + `country-projection/` (REQ-GEN-022 split extrusion vs projection-only).

## Phase 6 — Renderer sharing & scene adapters

- [x] L19-ZERO-COPY — Test zero-copy Babylon/Three sharing per profile; document fallback when unsupported.
- [x] L20-SCENE-ADAPTERS — Babylon.js and Three.js adapters (consume published outputs only, picking metadata, no scientific computation).

## Phase 7 — UI / queryer / E2E

- [x] L21-UI-SHELL — Vue UI (dataset/profile selection, phases, diagnostics, model/scene controls).
- [x] L22-QUERY — Query worker (250 ms debounce, latest request wins), search/filters/inspection.
- [x] L23-E2E — Playwright functional parity scenarios (load, year, projection, selection, dataset replacement, errors).

## Phase 8 — Final validation

- [x] L24-PARITY — CPU/WebGL2/WebGPU parity campaign on the 20-city dataset (relevant intermediates and final outputs).
- [x] L25-PERF — 5000-city performance campaign (WebGPU/WebGL2, 10 years, warmup, 5 runs, JSON output).
- [x] L26-VISUAL — Manual visual notebook executed and recorded.
- [x] L27-DOCS — README/DEVELOPER/specs/notebooks coherent; no references to removed legacy paths.

## Phase 9 — Post-rebuild evolutions (Lots 5A–6)

- [x] LOT-5A — Temporal playback (Play/Pause, `1x`/`2x`/`5x`) & floating draggable/resizable `YearBadge`.
- [x] LOT-5B — High-res `.png` export (`1x`/`2x`/`4x`, HUD overlays, `CC-BY — Software: F. Abdou | Data: A. L'Hostis`) & reproducible `.json` article presets (`ArticlePresetV1`).
- [x] LOT-5C — Adjustable cone opacity (`20%..100%`) & shader fragment masking of cone triangles occluded beneath active saddles (`a_saddleMask`).
- [x] LOT-5D — Visual 2-city picking on the 3D scene & interactive SVG 2D vertical cross-section (`CrossSection2D`).
- [x] LOT-6 — New dedicated generator `time-space-anamorphosis` (`REQ-GEN-028`): ETG-preserving spherical MDS + Shriveling hybrid with `SMax` pinning and directional cone slope coupling.
- [x] LOT-7A — Preserve user camera angle/zoom on projection blend, propagate `ignoreSteeperEngulfed` to `cone-seam-stitch` (Köln/Bonn void), and refine `conicEquidistant` projection stability.
- [x] LOT-7B — Sync `time-space-anamorphosis` with `Ignore` modes (`modeAlpha >= 0`), sort `ArcsLegend` fastest-to-slowest, and add `−`/`+` duration range controls to `TimeSpaceScale`.
- [x] LOT-7C — Enforce 2-segment cone-wall alignment on saddles, add per-mode `Under`/`Above` terrestrial arc elevation, and enable smooth fractional-year cone slope interpolation during `Play`.
- [x] LOT-8 — Radio-group `variantGroup` discriminant in manifests & orchestrator (`REQ-ORCH-013`), secondary-output replay for paused generators, and generator manifest refinement (`cone-intersections-*`, `cone-seam-stitch`).
- [x] LOT-9 — Dynamic `variantGroups` radio UI + `Compare O7 vs Exhaustive` parity benchmark in *Cones & Borders*, plus `time-space-anamorphosis-azimuthal` (`REQ-GEN-029`) variant.
- [x] LOT-10 — GTS V-fold junction `cone-flat-junction` (`REQ-GEN-030`), flat-neighbor exclusion & `fastest-terrestrial` CPU O7 routing (Köln/Bonn), exact 3D cone-ray broken arc midpoint (`terrestrial-arcs`), GTS labels/hover tooltips, compact inline checkboxes/radios, and non-overlapping floating HUD placement.
- [x] LOT-11 — GPU port of `fastest-terrestrial` into `cone-intersections-o7` (`webgpu.wgsl` + `webgl2.frag` via `.w` alpha packing), Piste A GPU shaders (`cone-flat-junction`), and Piste B `cone-flat-junction-dual-ring` (`REQ-GEN-031`) in `variantGroup: "cone-flat-junction"` for live UI evaluation.
- [x] LOT-12 — Bundle code-splitting (`vendor-three`, `vendor-babylon`, `vendor-vue`, lazy `smoke-hook.ts`), `gpu-flat-junction-runner.ts` (WebGPU/WebGL2 MRT for Piste A & Piste B), `viewport-benchmarks.ts` (`Compare Piste A vs Piste B`), and `tests/e2e/fastest-terrestrial-gpu.spec.ts`.
- [x] LOT-13 — Modularize oversized UI/GPU files (`gpu-flat-junction-backends.ts`, `viewport-geometry-packers.ts`, `viewport-tube-packers.ts`, `viewport-queries.ts`, `app-shell.css`, `app-shell-global.css`), reducing `gpu-flat-junction-runner.ts` below 600 lines and extracting >1,200 lines from `viewport-runtime.ts` and `App.vue`.
- [x] LOT-14 — Fix `coneFinalEcef` `C * N * 4` stride in `cone-flat-junction` (Piste A), `cone-flat-junction-dual-ring` (Piste B), and `gpu-flat-junction-runner.ts`, and flare `terrestrial-corridor-surface` saddles linearly from `0` at city apexes to `effWidth` at midpoint (folded-paper simple saddle).
- [x] LOT-15A — Bound flat `0°` cones to `d/2` Voronoi half-plane in `cone-intersections-o7` (`webgpu.wgsl`/`webgl2.frag`/CPU) and add dedicated GPU generator `cone-fast-subclip` (`REQ-GEN-032`) to clip fast-cone rims buried inside slower neighbor footprints (`Dresden/Berlin`) while preserving `Köln/Bonn` bypasses.
- [x] LOT-15B — Fix `terrestrial-corridor-surface` `far-cone` outer-edge neighbor clamp (removing `rSample = Math.min(rSample, rCone)` override + bounding-sphere `localCityDirs` pre-filter) and replace CPU `computeConeSaddleOcclusionMask` with GPU Stencil Buffer occlusion in `src/scene/three/index.ts` and `src/scene/babylon/index.ts`.
- [x] LOT-15C — Inject implicit `knnSelectedBySector` `Road` links in `time-space-anamorphosis` (fixing `Germany`/`Japan` with `Aircraft = Ignore`), extract shared `anamorphosis-common.ts`, and add `shaders/webgpu.wgsl` spherical MDS relaxation kernel.
- [x] LOT-16 — Factorize shared `PROJECTION_FRAGMENT_GLSL` (`src/scene/projection-glsl-common.ts`), extract `validation-enrichment.ts` from `validation.ts`, and add `tests/e2e/germany-regression.spec.ts`.
- [x] LOT-17 — Implement `cone-isochrones` (`REQ-GEN-033`) computing Dijkstra shortest travel times from `centerCityIndex` and 3D isochrone contour segments (`1 h / 2 h / 4 h`) along clipped cone surfaces.
- [x] LOT-18 — Implement `temporal-differential` (`REQ-GEN-034`) for $\Delta T = T(y_2) - T(y_1)$ accessibility differential mapping and automatic tunnel-effect detection (`detectTunnelEffectCities`, e.g. `Bonn` under `Köln`).
- [x] LOT-19 — Implement `src/ui/webm-exporter.ts` (`MediaRecorder` timeline animation capture with codec negotiation and clean fallback).
- [x] LOT-20 — Architectural remediation: move GPU runners from `src/ui/` into generator packages (`cone-intersections-o7`, `cone-fast-subclip`, `cone-flat-junction`, `time-space-anamorphosis`), move `viewport-benchmarks.ts` to `src/compute/benchmarks/`, and extract `src/core/orchestrator/dataset-pipeline.ts`.
- [x] LOT-21 — Modularize UI files: extract `src/ui/ExportPanel.vue` from `src/App.vue` and `src/ui/viewport-labels.ts` from `src/ui/viewport-runtime.ts`.
- [x] LOT-22 — Extract `src/compute/benchmarks/parity-20-dataset.ts` to bring `parity-20-campaign.ts` below 600 lines.
- [x] LOT-23 — Expose `getDagSnapshot()` / `replayNow()` on `CoreOrchestrator` and remove hardcoded generator names and manual GPU islands from `on-demand-pipeline.ts`, `pipeline-cone-stage.ts`, and `pipeline-anamorphosis-stage.ts` (`tests/orchestrator/dag-snapshot.test.ts`, `tests/orchestrator/agnostic-pipeline.test.ts`).
- [x] LOT-24 — Add `Pipeline / DAG` tab in 2nd position (`src/ui/PipelineDagTab.vue`), remove UI comparison buttons, cover all 7 `PROJECTION_IDS` in `cone-projection` / `country-projection` / `curve-projection` shaders, and fix `smoke-runtime.ts` dynamic imports (`tests/e2e/pipeline-dag.spec.ts`).
- [x] LOT-25 — Route `dataset-pipeline.ts` and `pipeline-curve-stage.ts` through `CoreOrchestrator.replayNow()`, remove dead `viewport-benchmarks.ts`, initialize `activeVariants` empty in `shell-state.ts`, dispose/recreate `CoreOrchestrator` on `setProfile()`, load initial DAG snapshot pre-dataset (`fetchInitialDagSnapshot`), and enforce `<= 600`-line file modularity across `src/`.
- [x] LOT-26 — Fix `webgpu -> webgl2` orchestrator fallback, `cone-flat-junction` `coneFoldedEcef` `Float32Array` output, split Piste B runner into `cone-flat-junction-dual-ring/gpu-runner.ts`, embed `documentation: "./README.md"` + inline SVG diagrams in all 33 generators, add DAG hover summary / left-click doc modal / right-click variant menu (`PipelineDagTab.vue`), update `markdown/`, and build unified `npm run doc` / `build:pages` portal (`Docs` header link).
- [x] LOT-27 — Port `cone-seam-stitch` to hybrid WebGPU compute (`shaders/webgpu.wgsl`) + WebGL2 GPGPU (`shaders/webgl2.frag`) via `gpu-runner.ts`, achieving **39.40 ms** median on 5,000 cities (`B2` WebGPU), with parity & pipeline-caching unit tests (`tests/generators/cone-seam-stitch.test.ts`).

## TDD exit criteria per lot

- Atomic REQ test written (RED) before or with implementation, then GREEN.
- Nominal + edge + error cases.
- No production GPU readback.
- No scientific calculation in UI/renderer adapters.
- Coverage measured; no unexplained drop.
- Documentation and REQ traceability updated.
