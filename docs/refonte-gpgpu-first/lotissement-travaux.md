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

- [x] L0-DOC — Single merged general normative specification (`specification-refonte-gpgpu-first.md`) and aligned documentation index.
- [x] L0-RESET — `src/` and `tests/` removed, tooling preserved.
- [x] L0-SPEC — Numbered detailed specification (`specification-detaillee-exigences.md`) with REQ, generator contracts, diagrams, traceability.
- [x] L0-ALIGN — `README.md`, `DEVELOPER.md`, `AGENTS.md`, test notebooks, and tooling scripts aligned with the blank-slate/TDD state.
- [x] L0-TOOLING — Biome (lint/format), Valibot (manifest validation), Vitest coverage, npm scripts (`check/test/test:coverage/build:pages/prepare:datasets`), Vite base path via `VITE_BASE_PATH`, GitHub Pages workflow.

## Phase 1 — Core contracts, generator packages, and session

- [ ] L1-CONTRACTS — TypeScript contracts (`src/contracts/`: session API, typed events/errors, stable IDs/opaque handles, Valibot manifest schema for folder manifests) + real contract tests in `tests/core/contracts.test.ts` (100% coverage on `src/contracts`), plus one atomic `it.todo` per REQ across `tests/core|data|orchestrator|gpu|ui`.
  - Manifest contract covers folder-based generators: per-folder manifest file (`manifest.json`, `manifest.yaml`/`.yml`, or `manifest.toml`), uniform `index.ts` entry point, and shader placement for `gpu`/`hybrid` kinds.
  - Next: turn each `it.todo` into a failing assertion (RED) immediately before implementing its lot, then GREEN.
- [ ] L2-CORE-SESSION — `ShrivelingCore` session and orchestrator skeleton with generator folder discovery.
  - Discovery: scan generator folders under `src/compute/generators/`, read one manifest per folder in priority order (`manifest.json`, `manifest.yaml`/`.yml`, `manifest.toml`), validate with Valibot, reject multiple manifests or invalid manifests with `MANIFEST_INVALID` and no partial session.
  - DAG: build deterministic topological order (lexicographic ID tie-break), validate cycles/missing dependencies/type mismatches/duplicate producers.
  - Lifecycle: instantiate each generator from its folder `index.ts` entry point; call `init(context)` in DAG order before any `run()` to prepare shared context; on `init` failure dispose initialized generators in reverse order and fail creation; dispose in reverse initialization order.
  - Core services: profile bound at creation (new orchestrator on profile change), named resource registry with atomic handle publication, `GpuCompute` binding point reserved, minimal dirty-subgraph planning.
  - Tests: `tests/orchestrator/manifest-discovery.test.ts` (JSON/YAML/TOML fixture folders, invalid/multiple manifests, DAG errors, init order, init-failure reverse dispose), `tests/orchestrator/profile.test.ts`, `tests/orchestrator/resource-registry.test.ts`, `tests/orchestrator/orchestrator.test.ts` (REQ-ORCH-001/002/003/010/011, REQ-GEN-024 GREEN).
- [ ] L3-REPLAY — 10-frame coalescing (`ReplayScheduler`), minimal dirty-subgraph execution (`executeReplaySubgraph`) via `init(context)`/`run()`/`dispose()`, staged atomic output publication on success (staging discarded on failure), no memory snapshot copy, view-only interaction isolation.
  - Tests: `tests/orchestrator/replay.test.ts` (REQ-ORCH-004/005/007/008/009 GREEN).

## Phase 2 — Data (tests first)

- [ ] L4-CSV — Canonical CSV parsing (`src/core/data/`: Papa Parse, dialect detection with explicit override, header checks, file/line/column/value diagnostics, no silent row dropping/coercion, dataset required/optional file classification).
  - Tests: `tests/data/csv-parse.test.ts` (REQ-DATA-001/002/003/004 GREEN, including real `datasets/19` bundle smoke test).
- [ ] L5-VALIDATION — Strict structural/referential dataset validation, no silent coercion, cityCode uniqueness and network/speed/enrichment reference checks.
  - Tests: `tests/data/validation.test.ts` (REQ-DATA-005/003/006/007 GREEN).
- [ ] L6-PREPARED — Deterministic compact `preparedData`, yearly speed equation, enrichment index, raw CSV text release.
  - Tests: `tests/data/prepared-data.test.ts`, `tests/data/speed-equation.test.ts`, `tests/data/enrichment-index.test.ts` (REQ-DATA-006/007/011, REQ-GEN-003 GREEN).
- [ ] L7-WORKER-DATASET — Dataset worker (parse/validate/prepare), dataset replacement (previous scene until structural validation), explicit errors.
  - Tests: `tests/integration/dataset-worker.test.ts`, `tests/integration/dataset-client.test.ts`, `tests/e2e/dataset-load.spec.ts` (REQ-DATA-008/009/010 GREEN).

## Phase 3 — Generator packages (static/geo, tests first per contract)

Every generator lot below creates one folder per generator under
`src/compute/generators/<generator-id>/` with its manifest file, uniform
`index.ts` entry point, implementation code, and shaders when applicable.

- [ ] L8-GEO — Generator folders `contour-nvectors/`, `city-contour-index/`, `country-tessellation/` (REQ-GEN-004/005/006) plus shared spherical utilities in `src/geometry/`.
  - Tests: folder manifests in the DAG, `tests/generators/contour-nvectors.test.ts`, `city-contour-index.test.ts`, `country-tessellation.test.ts`, `tests/generators/catalog.test.ts`.
- [ ] L9-STATIC-CITY — Generator folders `static-city-matrices/`, `cone-length-knn-base/` (REQ-GEN-007/008) with deterministic NED/ECEF matrices and spiral KNN base pool.
  - Tests: `tests/generators/static-city-matrices.test.ts`, `tests/generators/knn-base.test.ts`, catalog/DAG updated.
- [ ] L10-ANNUAL-TABLES — Generator folders `speed-alpha-table/`, `edge-transport-atlas/`, `border-raycast-tpays/` (REQ-GEN-010/011/012).
  - Tests: `tests/generators/speed-alpha-table.test.ts`, `tests/generators/edge-atlas.test.ts`, `tests/generators/tpays.test.ts`, catalog/DAG updated.

## Phase 4 — Cones (exhaustive first, then O7)

- [ ] L11-CONE-BASE — Generator folders `cone-topology/`, `raw-cones/`, `final-cone-geometry/` (REQ-GEN-013/014/017) with manifests, entry points, shader files for GPU/hybrid kinds, restriction modes, and VI rule.
- [ ] L12-CONE-EXHAUSTIVE — Generator folder `cone-intersections-exhaustive/` (REQ-GEN-015, correctness/benchmark reference).
- [ ] L13-CONE-O7 — Generator folder `cone-intersections-o7/` (REQ-GEN-016, direct face addressing + adjacent faces), same contract as exhaustive.
- [ ] L14-CONE-PARITY-BENCH — Exhaustive vs O7 benchmark harness (WebGPU/WebGL2, 20 then 5000 cities), documented decision.

## Phase 5 — Curves and countries

- [ ] L15-CURVES — Generator folders `curve-base-controls/`, `curve-height-precompute/`, `curve-topology/`, `annual-curve-geometry/` (REQ-GEN-018..021).
- [ ] L16-COUNTRIES — Generator folder `country-extrusion-projection/` (REQ-GEN-022).

## Phase 6 — GPU runtime / profiles / rendering

- [ ] L17-WEBGPU — WebGPU backend (`GpuCompute`, GPU resources, shader loading from generator folders, compute dispatch, published handles, timings where available).
- [ ] L18-WEBGL2 — WebGL2 backend (transform feedback / render-to-texture as selected per generator, shader loading from generator folders), same contract.
- [ ] L19-ZERO-COPY — Test zero-copy Babylon/Three sharing per profile; document fallback when unsupported.
- [ ] L20-SCENE-ADAPTERS — Babylon.js and Three.js adapters (consume published outputs only, picking metadata, no scientific computation).

## Phase 7 — UI / queryer / E2E

- [ ] L21-UI-SHELL — Vue UI (dataset/profile selection, phases, diagnostics, model/scene controls).
- [ ] L22-QUERY — Query worker (250 ms debounce, latest request wins), search/filters/inspection.
- [ ] L23-E2E — Playwright functional parity scenarios (load, year, projection, selection, dataset replacement, errors).

## Phase 8 — Final validation

- [ ] L24-PARITY — CPU/WebGL2/WebGPU parity campaign on the 20-city dataset (relevant intermediates and final outputs).
- [ ] L25-PERF — 5000-city performance campaign (WebGPU/WebGL2, 10 years, warmup, 5 runs, JSON output).
- [ ] L26-VISUAL — Manual visual notebook executed and recorded.
- [ ] L27-DOCS — README/DEVELOPER/specs/notebooks coherent; no references to removed legacy paths.

## TDD exit criteria per lot

- Atomic REQ test written (RED) before or with implementation, then GREEN.
- Nominal + edge + error cases.
- No production GPU readback.
- No scientific calculation in UI/renderer adapters.
- Coverage measured; no unexplained drop.
- Documentation and REQ traceability updated.
