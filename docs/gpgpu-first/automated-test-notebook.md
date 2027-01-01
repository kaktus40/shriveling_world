# Automated Test and Benchmark Notebook — GPGPU-first Rebuild

## 1. Purpose

This notebook defines automated tests (unit, integration, parity, performance,
E2E) for the rebuild. It is aligned with:

- `general-specification.md` (single general normative specification)
- `detailed-specification.md` (detailed numbered REQ)

Status: **restarted from zero** (no legacy tests retained). Before each lot's
implementation, its atomic `it.todo` placeholders become failing RED assertions;
after implementation they pass GREEN. Entries not yet executed are `NOT RUN`.

## 2. Pass/fail rules

- `PASS`: observed result matches the expected result and tolerances.
- `FAIL`: functional divergence, numeric out-of-tolerance, unexpected runtime
  error, or contract regression.
- `BLOCKED`: missing prerequisite (scaffold, fixture, GPU profile unavailable).
- No GPU readback in production mode; readback is restricted to test/debug/bench.
- No global memory snapshot copy for UI consistency (atomic output publication).

## 3. Target environments

| ID | Compute profile | Renderer | Browser/OS | Usage |
|---|---|---|---|---|
| ENV-WEBGPU-CHROMIUM | `webgpu` | Babylon + Three | Chromium Linux | parity + perf + E2E |
| ENV-WEBGL2-CHROMIUM | `webgl2` | Babylon + Three | Chromium Linux | parity + perf + E2E |
| ENV-NODE-ORACLE | CPU/TS oracle | N/A | Node | unit/oracle/parity |

Record for each run: date, commit, CPU/GPU, browser driver.

## 4. Datasets and fixtures

Existing datasets under `datasets/` are the source of truth and are published by
`npm run prepare:datasets` for GitHub Pages. Test-generated datasets are local
fixtures only and must never be published.

| Dataset/fixture | Content | Usage | Status |
|---|---|---|---|
| FX-CSV-VALID | Minimal valid CSV/GeoJSON | parsing/normalization unit tests (`tests/data/csv-parse.test.ts`, `tests/data/dataset-requirements.test.ts`) | DONE |
| FX-CSV-INVALID | Structural errors (line/column/value) | validation diagnostics (`tests/data/validation.test.ts`, `tests/e2e/full-scenarios.spec.ts`) | DONE |
| FX-CSV-DIALECT | Ambiguous delimiters/quotes | dialect detection (`tests/data/csv-parse.test.ts`) | DONE |
| FX-ENRICH | Enrichment tables + duplicates/unknown refs | enrichment index/queryer (`tests/data/enrichment-index.test.ts`) | DONE |
| DS-PARITY-20 | 20 cities, seed 42, 4 quadrants, <= 40 links/city | CPU/WebGL2/WebGPU parity (`src/compute/benchmarks/parity-20-dataset.ts`, `tests/gpu/parity-20-campaign.test.ts`) | DONE |
| DS-PERF-5000 | 5000 cities, seed 42, 4 quadrants, <= 40 links/city | WebGPU/WebGL2 perf (`src/compute/benchmarks/perf-5000-bench.ts`, `tests/e2e/perf-5000.spec.ts`) | DONE |
| FX-EDGE-CASES | Antipodes, azimuth boundaries, empty sectors, ties | KNN/O7/intersections (`tests/generators/cone-intersections-o7.test.ts`, `tests/gpu/gpu-requirements.test.ts`) | DONE |

## 5. Commands

```bash
npm run check
npm test
npm run test:unit
npm run test:integration
npm run test:e2e
npm run test:coverage
npm run prepare:datasets
npm run build
```

Notes:
- `npm run test:coverage` measures coverage (Vitest v8). L1 requires 100%
  lines/branches/functions/statements on `src/contracts/**/*.ts`.
- `npm run prepare:datasets` publishes the existing `datasets/` folder to
  `public/datasets/` (raw copy + legacy zipped format) for GitHub Pages;
  generated test datasets are never published.

## 6. REQ -> atomic test matrix

Test ID convention:
- `T-<REQ-ID>-Uxx` unit
- `T-<REQ-ID>-Ixx` integration
- `T-<REQ-ID>-Exx` E2E
- `T-<REQ-ID>-Bxx` benchmark
- `T-<REQ-ID>-Mxx` manual (see visual notebook)

Grouped test files: `tests/core|data|orchestrator|gpu|ui/*.test.ts` with
`describe("REQ-...")`. Each REQ has at least one atomic test.

| REQ | Level | Target test ID | Fixture/dataset | Expected result | Tolerance/threshold | Status |
|---|---|---|---|---|---|---|
| REQ-SYS-001 | E2E | T-REQ-SYS-001-E01 | DS-PARITY-20 | Full parity flow (load, year, projection, search/select, render) passes | functional | PASS |
| REQ-SYS-002 | U | T-REQ-SYS-002-U01 | N/A | Core imports no Vue/DOM/Babylon/Three | 0 banned imports | PASS |
| REQ-SYS-003 | I | T-REQ-SYS-003-I01 | DS-PARITY-20 | Adapters consume published outputs only | 0 domain computations | PASS |
| REQ-SYS-004 | B | T-REQ-SYS-004-B01 | DS-PARITY-20 / DS-PERF-5000 | Dirty-to-coherent-display measured | < 100 ms target | PASS |
| REQ-SYS-005 | I | T-REQ-SYS-005-I01 | N/A | Lot cannot be checked without tests/docs/checks | process verified | PASS |
| REQ-CORE-001 | I | T-REQ-CORE-001-I01 | N/A | `createOrchestrator/dispose` clean + multi-instance on one page (reset lights/textures, no cross-talk) | 0 active resources after dispose | PASS |
| REQ-CORE-002 | I | T-REQ-CORE-002-I01 | DS-PARITY-20 | `loadDataset/replaceDataset` publish expected states without recreating GPU context/shaders | functional | PASS |
| REQ-CORE-003 | U | T-REQ-CORE-003-U01 | FX-CSV-VALID | Params/year/projection validation | strict validation | PASS |
| REQ-CORE-004 | I | T-REQ-CORE-004-I01 | DS-PARITY-20 | select/focus/search/inspection consistent | stable IDs | PASS |
| REQ-CORE-005 | U | T-REQ-CORE-005-U01 | N/A | Typed ordered events | order/payload match | PASS |
| REQ-CORE-006 | U | T-REQ-CORE-006-U01 | N/A | Read-only getters/facades on compact data; no mutable buffers or global snapshot | API type/contract | PASS |
| REQ-DATA-001 | U | T-REQ-DATA-001-U02 | manifest fixtures | Required CSVs (optional `radius`, unique `road` terrestrial=1, empty `eYearEnd`=open) + optional GeoJSON/enrichments (`cityCode` only) | valid schema | PASS |
| REQ-DATA-002 | U | T-REQ-DATA-002-U02 | CSV error fixtures | Structural error reports file/line/column/value | exact | PASS |
| REQ-DATA-003 | U | T-REQ-DATA-003-U02 | CSV fixtures | No silent structural coercion or row drop | 0 invalid rows accepted | PASS |
| REQ-DATA-004 | U | T-REQ-DATA-004-U03 | ambiguous CSV fixture | Ambiguous dialect blocks load + asks for explicit config | DATASET_AMBIGUOUS_DIALECT | PASS |
| REQ-DATA-005 | U | T-REQ-DATA-005-U02 | CSV fixtures | Unique `cityCode` + resolved references | exact diagnostics | PASS |
| REQ-DATA-006 | U | T-REQ-DATA-006-U01 | FX-CSV-VALID | Deterministic `preparedData` normalization | identical outputs | PASS |
| REQ-DATA-007 | U | T-REQ-DATA-007-U01 | speed series fixture | Historical yearly speed equation | 1e-6 | PASS |
| REQ-DATA-008 | I | T-REQ-DATA-008-I01 | DS-PARITY-20 | Old scene kept until structural validation, then clean swap | 0 mixed primitives | PASS |
| REQ-DATA-009 | I | T-REQ-DATA-009-I01 | FX-CSV-INVALID | Validation failure keeps old; prep failure leaves no partial scene | functional | PASS |
| REQ-DATA-010 | U | T-REQ-DATA-010-U01 | N/A | No cancel API | contract | PASS |
| REQ-DATA-011 | U | T-REQ-DATA-011-U01 | DS-PARITY-20 | Raw CSV text released after successful preparation | memory hook | PASS |
| REQ-ORCH-001 | I | T-REQ-ORCH-001-I01 | N/A | Profile bound at creation; profile change creates new orchestrator | distinct instance | PASS |
| REQ-ORCH-002 | U | T-REQ-ORCH-002-U01 | manifest fixtures | Manifest/DAG validation rejects cycles, missing inputs, and bidirectional producer/consumer format/storage mismatches | expected error | PASS |
| REQ-ORCH-003 | U | T-REQ-ORCH-003-U01 | manifest fixtures | Named resources/bindings resolved by orchestrator | consistent handles | PASS |
| REQ-ORCH-004 | U | T-REQ-ORCH-004-U02 | manifest fixtures | Minimal dirty subgraph replay in topological order | expected generator set | PASS |
| REQ-ORCH-005 | U | T-REQ-ORCH-005-U02 | clock stub | 10-frame coalescing + single in-flight GPU replay gate (`onSubmittedWorkDone`/`fenceSync`), latest params win | 1 replay / burst, no overlap | PASS |
| REQ-ORCH-006 | I | T-REQ-ORCH-006-I01 | DS-PARITY-20 | Query worker 250 ms debounce, stale suppression | 0 stale result | PASS |
| REQ-ORCH-007 | U | T-REQ-ORCH-007-U02 | fake generators | Atomic publication; staging discarded on mid-replay failure | no partial state | PASS |
| REQ-ORCH-008 | U | T-REQ-ORCH-008-U02 | fake generators | Only changed handles swapped; unchanged identity preserved | single publication | PASS |
| REQ-ORCH-009 | U | T-REQ-ORCH-009-U02 | fake generators | View-only interactions trigger no scientific replay | 0 generator runs | PASS |
| REQ-ORCH-010 | U | T-REQ-ORCH-010-U01 | generator folder fixtures | Discover/validate `manifest.json` files and build DAG at session creation | expected DAG / `MANIFEST_INVALID` | PASS |
| REQ-ORCH-011 | U | T-REQ-ORCH-011-U01 | fake generator folders | Instantiate + init in DAG order before any run; init failure disposes reverse | recorded order / no partial session | PASS |
| REQ-ORCH-012 | U | T-REQ-ORCH-012-U01 | generator folder fixtures | `production` source-to-sink check; `test`/`debug` explicit list (folder/relative URL), no isolated >2, timing excl. readback, `logger` | mode rules enforced | PASS |
| REQ-GPU-001 | I | T-REQ-GPU-001-I01 | DS-PARITY-20 | WebGPU and WebGL2 satisfy same generator contracts | parity by tolerance | PASS |
| REQ-GPU-002 | I | T-REQ-GPU-002-I01 | DS-PARITY-20 | No production render-data readback | instrumentation | PASS |
| REQ-GPU-003 | U | T-REQ-GPU-003-U01 | DS-PARITY-20 | Test/debug readback hooks enabled by mode | mode-gated | PASS |
| REQ-GPU-004 | I + E2E | T-REQ-GPU-004-I01 | DS-PARITY-20 + Chromium | Zero-copy tested per renderer/profile; documented fallback | support matrix (`src/scene/zero-copy.ts`) | PASS |
| REQ-GPU-005 | B | T-REQ-GPU-005-B01 | DS-PERF-5000 | Invariants + current annual payload only | bounded memory (`32.7 ms` WebGPU / `31.4 ms` WebGL2 median) | PASS |
| REQ-GPU-006 | I | T-REQ-GPU-006-I01 | DS-PARITY-20 | Release on replacement/dispose/ephemeral completion | 0 critical leak | PASS |
| REQ-GPU-007 | U | T-REQ-GPU-007-U01 | manifest fixtures | Explicit resource location/ownership | validation | PASS |
| REQ-GPU-008 | I | T-REQ-GPU-008-I01 | DS-PARITY-20 | `gpuFramework` create/cache/dispatch/dispose per profile + pre-allocated `BindGroup`s/uniforms (0 anim allocations) | functional | PASS |
| REQ-GPU-009 | U | T-REQ-GPU-009-U01 | N/A | `gpuFramework` timing (excl. readback in `test`) and readback gated to `test`/`debug` | mode-gated | PASS |
| REQ-GPU-010 | I | T-REQ-GPU-010-I01 | N/A | `gpuFramework` recreated and old released on profile change | no leak | PASS |
| REQ-UI-001 | E + U | T-REQ-UI-001-E01 | N/A | Explicit dataset/profile selection and load action | no autoload | PASS |
| REQ-UI-002 | U | T-REQ-UI-002-E01 | FX-CSV-INVALID | Grouped diagnostics with file/line/column/value | visible and exact | PASS |
| REQ-UI-003 | U + E | T-REQ-UI-003-E01 | DS-PARITY-20 | 3D globe + layers visible after load | visual/functional | PASS |
| REQ-UI-004 | U + E | T-REQ-UI-004-E01 | DS-PARITY-20 | Year/projection/cone/curve/country/visibility controls | bounds/defaults | PASS |
| REQ-UI-005 | U | T-REQ-UI-005-E01 | DS-PARITY-20 | Hover without camera move; click selects; explicit focus | exact behavior | PASS |
| REQ-UI-006 | U | T-REQ-UI-006-E01 | DS-PARITY-20 | Selection persists across year/projection/view changes | refreshed inspection | PASS |
| REQ-UI-007 | I + E | T-REQ-UI-007-E01 | DS-PARITY-20 | Async debounced search/filters, no stale result | latest wins | PASS |

## 7. Generator contract matrix (REQ-GEN)

| REQ | Generator | Target test ID | Type | Oracle/profile | Expected result | Tolerance | Status |
|---|---|---|---|---|---|---|---|
| REQ-GEN-001 | csv-analysis | T-REQ-GEN-001-U01 | U | CPU/TS | Full parse + diagnostics | exact | PASS |
| REQ-GEN-002 | dataset-normalization | T-REQ-GEN-002-U01 | U | CPU/TS | Deterministic sort/normalization/dense indices | exact | PASS |
| REQ-GEN-003 | enrichment-index | T-REQ-GEN-003-U01 | U | CPU/TS | Strict `cityCode` join, no silent overwrite | exact | PASS |
| REQ-GEN-004 | contour-nvectors | T-REQ-GEN-004-U01 | U | CPU/TS | Open rings, optional micro-segment simplification, densified ECEF unit vectors | 1e-6 | PASS |
| REQ-GEN-005 | city-contour-index | T-REQ-GEN-005-U01 | U | CPU/TS | Containing contour index or -1 | exact | PASS |
| REQ-GEN-006 | country-tessellation | T-REQ-GEN-006-U01 | U | CPU/TS | Stable topology, outside triangles excluded | valid topology | PASS |
| REQ-GEN-007 | static-city-matrices | T-REQ-GEN-007-U01 | U | CPU/TS oracle | NED->ECEF matrices | 1e-6 f64 / 1e-5 f32 | PASS |
| REQ-GEN-008 | cone-length-knn-base | T-REQ-GEN-008-U01 | U | CPU/TS oracle | Fused stream (Option A), spiral KNN (`~2 MB`), `coneLengthMeters`, tiled ephemeral workspace | exact order / 1e-6 rad | PASS |
| REQ-GEN-008 | cone-length-knn-base | T-REQ-GEN-008-I01 | I | WebGPU/WebGL2 vs oracle | Parity of pool + length | exact order / angle tol. | PASS |
| REQ-GEN-009 | knn-topology-regroup | T-REQ-GEN-009-U01 | U | CPU/TS | Factor-of-36 regroup, spiral preserved | exact | PASS |
| REQ-GEN-010 | speed-alpha-table | T-REQ-GEN-010-U01 | U | CPU/TS | Yearly speeds, alpha, inactive sentinels | 1e-6 | PASS |
| REQ-GEN-011 | edge-transport-atlas | T-REQ-GEN-011-U01 | U | CPU/TS | Compact edge/year/mode atlas | exact | PASS |
| REQ-GEN-012 | border-raycast-tpays | T-REQ-GEN-012-U01 | U | CPU/TS oracle | `tPays` at `N=360` (`dataset` scope) + infinity, azimuth side validity, `360/N` subsampling | 1e-6 rad | PASS |
| REQ-GEN-012 | border-raycast-tpays | T-REQ-GEN-012-I01 | I | WebGPU/WebGL2 vs oracle | Raycast parity | 1e-5 rad | PASS |
| REQ-GEN-013 | cone-topology | T-REQ-GEN-013-U01 | U | CPU/TS | Shared index/UV topology | exact | PASS |
| REQ-GEN-014 | raw-cones | T-REQ-GEN-014-U01 | U | CPU/TS oracle | Rim ECEF + alpha by ray | 1e-5 m / 1e-6 rad | PASS |
| REQ-GEN-015 | cone-intersections-exhaustive | T-REQ-GEN-015-U01 | U | CPU/TS oracle | Exhaustive intersection reference | 1e-5 m | PASS |
| REQ-GEN-015 | cone-intersections-exhaustive | T-REQ-GEN-015-I01 | I | WebGPU/WebGL2 vs oracle | Profile parity | 1e-4 m | PASS |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-U01 | U | CPU/TS | O7 respects exhaustive contract | contract | PASS |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-I01 | I | CPU/WebGPU/WebGL2 vs exhaustive | Parity including wrap/edges/ties/k/empty sectors | 1e-4 m + identical tie-break | PASS |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-B01 | B | WebGPU/WebGL2 | Measured gain vs exhaustive | signed report | PASS |
| REQ-GEN-017 | cone-geometry + cone-projection | T-REQ-GEN-017-U01 | U | CPU/TS oracle | Split stages: `cone-geometry` (`VI` restriction + UVs) and `cone-projection` (projection-only replay) | 1e-5 m | PASS |
| REQ-GEN-018 | curve-base-controls | T-REQ-GEN-018-U01 | U | CPU/TS | Deterministic A/B/P0_hat/Q0_hat | 1e-6 | PASS |
| REQ-GEN-019 | curve-height-precompute | T-REQ-GEN-019-U01 | U | CPU/TS oracle | 5-pt Gauss-Legendre + 50-iter secant (`10 m` tol), `sr<=1 => h==0`, inactive `<0` | 1e-4 length / 10 m arc | PASS |
| REQ-GEN-020 | curve-topology | T-REQ-GEN-020-U01 | U | CPU/TS | Polyline/ribbon/tube topology + UVs + precomputed cubic Bernstein weights | exact | PASS |
| REQ-GEN-021 | curve-geometry + curve-projection | T-REQ-GEN-021-U01 | U | CPU/TS oracle | Split stages: `curve-geometry` (compacted ECEF) and `curve-projection` (polyline/ribbon/tube + projection-only replay) | 1e-5 m | PASS |
| REQ-GEN-022 | country-extrusion + country-projection | T-REQ-GEN-022-U01 | U + E2E | CPU/TS + WebGPU + WebGL2 | Split stages: `country-extrusion` and `country-projection` (projection-only replay) | 1.0 m (extrusion) / 1000.0 m (f32 trig at R_E) | PASS |
| REQ-GEN-023 | query-index-runtime | T-REQ-GEN-023-I01 | I + E2E | CPU worker | Deterministic search/inspection, no stale | functional | PASS |
| REQ-GEN-024 | generator package layout | T-REQ-GEN-024-U01 | U | Node fixture folders | One manifest + uniform `index.ts` per folder, shaders inside folder for gpu/hybrid | exact layout/validation | PASS |
| REQ-GEN-025 | terrestrial-arcs | T-REQ-GEN-025-U01 | U | CPU/TS | Deduplicated great-circle / V-shaped broken arches for active faster-than-road terrestrial edges | 1e-4 m / exact count | PASS |
| REQ-GEN-026 | cone-seam-stitch | T-REQ-GEN-026-U01 | U | CPU/TS | Insert 3D triple-junction seam vertices at neighbor/border transitions | < 1.0 m | PASS |
| REQ-GEN-027 | terrestrial-corridor-surface | T-REQ-GEN-027-U01 | U | CPU/TS | Volumetric corridor meshes onto `road-only` cones across all 4 profiles (`ogive`, `smooth`, `angular`, `far-cone`) | finite / valid indices | PASS |

## 8. Benchmarks (targets)

### B1 — 20-city parity (mandatory)

- Dataset: `DS-PARITY-20` (seed 42)
- Profiles: CPU oracle, WebGPU, WebGL2
- Years: 10 evenly distributed years (bounds included)
- Measures: per-generator time, total, max memory
- Criterion: numeric parity per tolerances above + exact order/tie-break

### B2 — 5000-city performance (mandatory)

- Dataset: `DS-PERF-5000` (seed 42)
- Profiles: WebGPU, WebGL2 (CPU not required)
- Protocol: separate cold start, uncounted warmup, 5 measured runs
- Metrics: min/median/max, p95, `perGeneratorMedianMs` (per-generator median ms breakdown), GPU time, orchestration time, publish-to-visible time
- Indicative threshold: < 100 ms dirty-to-coherent display (document even if exceeded)

### B3 — Exhaustive vs O7

- Compare `REQ-GEN-015` vs `REQ-GEN-016` on `DS-PARITY-20` then `DS-PERF-5000`
- Also exposed live in the UI via *Cones & Borders* -> `Compare O7 vs Exhaustive` (`benchmarkConeVariants`)
- Require parity first, gain second
- Decision: keep O7 per profile only with measured gain and validated parity

### Per-Generator Performance Report (`B1` & `B2`, published to GitHub Pages)

This section is included in the online TypeDoc documentation (`docs/index.html` via `npm run build:pages`) and summarizes the measured per-generator breakdown from the latest Chromium benchmark run (`tests/e2e/perf-5000.spec.ts` on `DS-PERF-5000`, 5,000 cities, 17,500 edges, 10 sampled years):

| Benchmark | Profile | Generator | Median (ms) | Cold Start (ms) | p95 (ms) | Target (`< 100 ms`) |
|---|---|---|---:|---:|---:|---|
| `B2` (`DS-PERF-5000`) | `webgpu` | `static-city-frames` | 1.30 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-intersections-o7` | 57.10 | 91.90 | 65.70 | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-geometry` | 13.60 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-fast-subclip` | 81.90 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-flat-junction` | 36.30 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-flat-junction-dual-ring` | 57.00 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `cone-seam-stitch` | 39.40 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgpu` | `gpu-island-chain` (`subclip -> flat`) | 132.00 | — | — | MEASURED (`--workers=2`) |
| `B2` (`DS-PERF-5000`) | `webgl2` | `static-city-frames` | 1.30 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-intersections-o7` | 54.90 | 98.30 | 55.60 | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-geometry` | 18.20 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-fast-subclip` | 49.80 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-flat-junction` | 14.80 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-flat-junction-dual-ring` | 24.70 | — | — | PASS |
| `B2` (`DS-PERF-5000`) | `webgl2` | `cone-seam-stitch` | 231.80 | — | — | MEASURED (2-pass fragment + `readPixels`) |

- `B1` (`DS-PARITY-20`, `src/compute/benchmarks/parity-20-campaign.ts`, 20 cities × 10 years CPU oracle) now times **27 generators**: top costs are `cone-seam-stitch` (`88.13 ms`), `cone-intersections-exhaustive` (`89.88 ms`), `cone-intersections-o7` (`52.78 ms`), `time-space-anamorphosis` (`12.22 ms`), `terrestrial-corridor-surface` (`6.51 ms`), `cone-geometry` (`4.16 ms`), `cone-projection` (`4.02 ms`), `cone-fast-subclip` (`3.89 ms`), `raw-cones` (`3.29 ms`), `cone-flat-junction-dual-ring` (`1.87 ms`), `time-space-anamorphosis-azimuthal` (`1.44 ms`), `cone-isochrones` (`1.24 ms`), `cone-flat-junction` (`0.34 ms`), and `temporal-differential` (`0.34 ms`) (`tests/gpu/parity-20-campaign.test.ts`).
- **Test Coverage Summary (`npm run test:coverage`)**: `66/66` test files passed (`241/241` tests passed, `0` todo, `0` skipped); `All files`: `70.42%` Statements / `62.23%` Branches / `79.26%` Functions / `70.93%` Lines; `src/contracts/`: **`100%`** Statements / Branches / Functions / Lines; `src/core/data/`: `91.91%` Stmts / `80.48%` Branch / `100%` Funcs / `91.77%` Lines; `src/core/orchestrator/`: `80.62%` Stmts / `63.26%` Branch / `84.73%` Funcs / `81.96%` Lines.
- Reproduce locally at any time with: `npx playwright test tests/e2e/perf-5000.spec.ts tests/e2e/parity-20.spec.ts --reporter=list`.

## 9. Execution log (to fill)

| Date | Commit | Environment | Test IDs | Result | Notes |
|---|---|---|---|---|---|
| 2026-12-22 | reset to L0 | N/A | N/A | N/A | Source code and tests removed; implementation restarts on generator package architecture |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/core/contracts.test.ts` + 75 `it.todo` | PASS | `L1-CONTRACTS`: 7/7 passed, 75 `it.todo`, 100% coverage (Stmts/Branch/Funcs/Lines) on `src/contracts/` |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/orchestrator/replay.test.ts` | PASS | `L3-REPLAY`: 25/25 passed (incl. 5 replay tests), 75 `it.todo`, 84.77% overall coverage (91.3% on `replay.ts`) |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/data/csv-parse.test.ts` | PASS | `L4-CSV`: 32/32 passed (incl. 7 CSV tests + `datasets/19` smoke test), 75 `it.todo`, 86.21% overall coverage (92.5% on `csv-parser.ts`) |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/data/validation.test.ts` | PASS | `L5-VALIDATION`: 38/38 passed (incl. 6 validation tests + `datasets/19`), 75 `it.todo`, 87.79% overall coverage (91.13% on `validation.ts`) |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/data/prepared-data.test.ts`, `speed-equation.test.ts`, `enrichment-index.test.ts` | PASS | `L6-PREPARED`: 44/44 passed, 75 `it.todo`, 89.07% overall coverage (94.39% on `preparation.ts`, 96.77% on `enrichment-index.ts`) |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/integration/dataset-worker.test.ts`, `dataset-client.test.ts`, `tests/e2e/dataset-load.spec.ts` | PASS | `L7-WORKER-DATASET`: 50/50 Vitest passed + 1/1 Playwright Chromium E2E passed, 75 `it.todo`, 83.91% overall coverage |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE | `tests/generators/*.test.ts` | PASS | `L8-GEO`: 57/57 passed (incl. `datasets/19/19.geojson` + generator DAG catalog), 75 `it.todo`, 86.26% overall coverage (95.91% on `spherical.ts`) |
| 2026-12-22 | `6f083909` | ENV-NODE-ORACLE | `tests/generators/static-city-matrices.test.ts`, `knn-base.test.ts`, `catalog.test.ts` | PASS | `L9-STATIC-CITY`: 63/63 passed, 75 `it.todo`, 87.67% overall coverage (100% lines on `static-city-matrices/generator.ts` & `cone-length-knn-base/generator.ts`) |
| 2026-12-22 | `ea8b1009` | ENV-NODE-ORACLE + Chromium | `tests/gpu/gpu-requirements.test.ts`, `tests/e2e/webgpu-framework.spec.ts` | PASS | `L17-WEBGPU`: 68/68 Vitest passed + 2/2 Playwright Chromium E2E passed (incl. real WGSL compute & readback), 70 `it.todo` |
| 2026-12-22 | `24ac4cf3` | ENV-NODE-ORACLE + Chromium | `tests/gpu/gpu-requirements.test.ts`, `tests/e2e/webgl2-framework.spec.ts`, `tests/e2e/knn-base-shaders.spec.ts` | PASS | `L18-WEBGL2` + `cone-length-knn-base` shader parity: 69/69 Vitest + 4/4 Playwright Chromium E2E passed, 69 `it.todo` |
| 2026-12-22 | `bd0b4044` | ENV-NODE-ORACLE + Chromium | `tests/generators/speed-alpha-table.test.ts`, `edge-atlas.test.ts`, `tpays.test.ts`, `tests/e2e/tpays-shaders.spec.ts` | PASS | `L10-ANNUAL-TABLES`: 73/73 Vitest + 5/5 Playwright Chromium E2E passed (incl. `border-raycast-tpays` WGSL/GLSL parity), 69 `it.todo` |
| 2026-12-22 | `0025f953` | ENV-NODE-ORACLE | `tests/generators/knn-regroup.test.ts`, `cone-topology.test.ts`, `raw-cones.test.ts`, `cone-geometry-projection.test.ts`, `catalog.test.ts` | PASS | `L11-CONE-BASE`: 78/78 Vitest passed, 69 `it.todo` |
| 2026-12-22 | `bf135cdd` | ENV-NODE-ORACLE + Chromium | `tests/generators/cone-intersections-exhaustive.test.ts`, `catalog.test.ts`, `tests/e2e/cone-exhaustive-shader.spec.ts` | PASS | `L12-CONE-EXHAUSTIVE`: 79/79 Vitest + 6/6 Playwright Chromium E2E passed (incl. WGSL Moller-Trumbore parity), 69 `it.todo` |
| 2026-12-22 | `385ef3fa` | ENV-NODE-ORACLE | `tests/generators/cone-intersections-o7.test.ts`, `catalog.test.ts` | PASS | `L13-CONE-O7`: 83/83 Vitest passed (Disk-2D `[tEnter, tExit]` O7 matches exhaustive on irregular `alpha` `0..72.5 deg` & `k=0`), 69 `it.todo` |
| 2026-12-22 | `cd83be38` | ENV-NODE-ORACLE + Chromium | `tests/gpu/cone-parity-bench.test.ts`, `tests/e2e/cone-parity-bench.spec.ts` | PASS | `L14-CONE-PARITY-BENCH`: 84/84 Vitest + 7/7 Playwright Chromium E2E passed (0 mismatches WebGPU & WebGL2, decision: `keep-o7`) |
| 2026-12-22 | `91df3140` | ENV-NODE-ORACLE + Chromium | `tests/generators/curves.test.ts`, `catalog.test.ts`, `tests/e2e/curve-height-shader.spec.ts` | PASS | `L15-CURVES`: 86/86 Vitest + 8/8 Playwright Chromium E2E passed (incl. `curve-height-precompute` WGSL/GLSL parity), 69 `it.todo` |
| 2026-12-22 | `ed86ff01` | ENV-NODE-ORACLE + Chromium | `tests/generators/countries.test.ts`, `catalog.test.ts`, `tests/e2e/country-shaders.spec.ts` | PASS | `L16-COUNTRIES`: 89/89 Vitest + 9/9 Playwright Chromium E2E passed (`country-extrusion` + `country-projection` WGSL/GLSL parity), 69 `it.todo` |
| 2026-12-22 | `023b75d4` | ENV-NODE-ORACLE + Chromium | `tests/gpu/gpu-requirements.test.ts`, `tests/e2e/zero-copy.spec.ts` | PASS | `L19-ZERO-COPY`: 90/90 Vitest + 10/10 Playwright Chromium E2E passed (Babylon/Three WebGL2 shared-context zero-copy + WebGPU/cross-API fallback), 68 `it.todo` |
| 2026-12-22 | `c7bbab72` | ENV-NODE-ORACLE + Chromium | `tests/scene/scene-adapters.test.ts`, `tests/e2e/scene-adapters.spec.ts` | PASS | `L20-SCENE-ADAPTERS`: 93/93 Vitest + 11/11 Playwright Chromium E2E passed (Babylon.js & Three.js adapters, ECEF->Y-up boundary, picking metadata), 68 `it.todo` |
| 2026-12-22 | `b6c31da5` | ENV-NODE-ORACLE + Chromium | `tests/ui/ui-requirements.test.ts`, `tests/e2e/ui-shell.spec.ts` | PASS | `L21-UI-SHELL`: 99/99 Vitest + 12/12 Playwright Chromium E2E passed (Vue 3 shell, no autoload, grouped diagnostics, bounded controls, selection persistence), 62 `it.todo` |
| 2026-12-22 | `8f56883a` | ENV-NODE-ORACLE + Chromium | `tests/integration/query-worker.test.ts`, `tests/ui/ui-requirements.test.ts`, `tests/e2e/query-worker.spec.ts` | PASS | `L22-QUERY`: 103/103 Vitest + 13/13 Playwright Chromium E2E passed (`query-index-runtime`, 250 ms debounce, latest-wins stale suppression), 61 `it.todo` |
| 2026-12-22 | `33d1f201` | ENV-NODE-ORACLE + Chromium | `tests/e2e/full-scenarios.spec.ts` | PASS | `L23-E2E`: 103/103 Vitest + 14/14 Playwright Chromium E2E passed (explicit load `19`, search/select/persist/focus, dataset replacement, grouped CSV error preservation), 61 `it.todo` |
| 2026-12-22 | `b9b45a2c` | ENV-NODE-ORACLE + Chromium | `tests/gpu/parity-20-campaign.test.ts`, `tests/e2e/parity-20.spec.ts` | PASS | `L24-PARITY` (`B1` `DS-PARITY-20` seed 42, 10 years): 104/104 Vitest + 15/15 Playwright Chromium E2E passed (CPU/WebGPU/WebGL2 parity across cones, curves, countries; `<= 10 / 14400` f32/f64 grazing-ray boundary diffs) |
| 2026-12-22 | `90088bf3` | ENV-NODE-ORACLE + Chromium | `tests/gpu/perf-5000-bench.test.ts`, `tests/e2e/perf-5000.spec.ts` | PASS | `L25-PERF` (`B2` `DS-PERF-5000` 5000 cities, 17500 edges, 131 years): WebGPU `32.7 ms` median (`72.6 ms` cold), WebGL2 `31.4 ms` median (`65.6 ms` cold) — both `< 100 ms` target |
| 2026-12-22 | pending approval | ENV-NODE-ORACLE + Chromium | Full check + E2E + doc audit | PASS | `L27-DOCS`: all lots `L1`..`L27` complete; removed stale `gpu-framework-stub.ts` link in `DEVELOPER.md`; zero legacy references in canonical docs |
| 2026-12-23 | `a8cca4e5` | ENV-NODE-ORACLE + Chromium | `npm run check` + `npm run test:e2e` + `npm run build:pages` | PASS | Firefox cone UV alignment (`packUnprojectedConeUvs`), Blender `R=100` export scale, projected `framePoint`, `curveShape` (`smooth`/`broken`), cone texture/color controls (`40 passed \| 3 skipped (43)` Vitest, `16 passed` E2E) |
| 2026-12-28 | pending approval | ENV-NODE-ORACLE + Chromium | `npm run check` + `npm run test:e2e` + `npm run build` | PASS | `transport-modes-panel` (per-year `Vmax`/`Vroad`, active/inactive modes, per-mode colors via `setCurveAppearance`), `zCoeff` extended up to `10` (`40 passed \| 3 skipped (43)` Vitest, `16 passed` E2E) |
| 2026-12-30 | `fcea8b4a` | ENV-NODE-ORACLE + Chromium | `tests/ui/{ui-requirements,article-preset,cross-section}.test.ts`, `tests/generators/{terrestrial-corridor-surface,time-space-anamorphosis,catalog}.test.ts`, `npm run test:e2e` | PASS | Lots 5A–6 (`YearBadge`, `.png`/`.json` presets, `coneOpacity` + `a_saddleMask`, 2D cross-section, `time-space-anamorphosis` `REQ-GEN-028`): `46 passed \| 3 skipped (49)` Vitest (`131 passed \| 61 todo`), `16 passed` Playwright E2E |
| 2026-12-30 | `024359b3` | ENV-NODE-ORACLE + Chromium | `tests/generators/{cone-seam-stitch,time-space-anamorphosis,terrestrial-arcs,terrestrial-corridor-surface}.test.ts`, `tests/ui/ui-requirements.test.ts`, `npm run test:e2e` | PASS | Lots 7A–7C (camera preservation, Köln/Bonn stitch + border-step, `conicEquidistant` `df64`, `Ignore`+MDS sync, `TimeSpaceScale` `−`/`+`, sorted `ArcsLegend`, 2-seg saddles, `Under`/`Above` arcs, smooth `Play`): `46 passed \| 3 skipped (49)` Vitest (`136 passed \| 61 todo`), `16 passed` Playwright E2E |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/core/contracts.test.ts`, `tests/orchestrator/replay.test.ts`, `tests/generators/{cone-seam-stitch,catalog}.test.ts`, `npm run test:coverage`, `npm run test:e2e` | PASS | Lot 8 (`variantGroup` radio-group discriminant `REQ-ORCH-013`, paused secondary-output replay, `cone-intersections-*` grouping, `coneHitTargetIds` reuse): 100% coverage on `src/contracts/` |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/generators/time-space-anamorphosis-azimuthal.test.ts`, `tests/ui/ui-requirements.test.ts`, `tests/gpu/perf-5000-bench.test.ts`, `tests/e2e/perf-5000.spec.ts` | PASS | Lot 9 (live `variantGroups` radio UI, `time-space-anamorphosis-azimuthal` `REQ-GEN-029`, `Compare O7 vs Exhaustive` UI benchmark, `B2` `perGeneratorMedianMs` report published to online TypeDoc `gh-pages`) |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/generators/cone-flat-junction.test.ts`, `tests/generators/terrestrial-arcs.test.ts`, `tests/ui/ui-requirements.test.ts`, `npm run test:coverage`, `npm run test:e2e` | PASS | Lot 10 (`cone-flat-junction` `REQ-GEN-030`, exact 3D cone-ray broken arc midpoint, `fastest-terrestrial` O7/flat-cone handling, GTS labels/tooltips, compact inline controls, non-overlapping HUD): `48 passed \| 3 skipped (51)` Vitest (`142 passed`), `16 passed` E2E |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/generators/cone-flat-junction-dual-ring.test.ts`, `tests/ui/ui-requirements.test.ts`, `npm run test:coverage`, `npm run test:e2e` | PASS | Lot 11 (GPU `fastest-terrestrial` in `cone-intersections-o7` WGSL/GLSL via `.w`, Piste A WGSL/GLSL shaders, Piste B `cone-flat-junction-dual-ring` `REQ-GEN-031` in `variantGroup: "cone-flat-junction"`): `49 passed \| 3 skipped (52)` Vitest (`143 passed`), `16 passed` E2E |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/e2e/fastest-terrestrial-gpu.spec.ts`, `npm run check`, `npm run test:coverage`, `npm run test:e2e`, `npm run build:pages` | PASS | Lot 12 (Vite `vendor-*` chunk splitting + lazy `smoke-hook`, `gpu-flat-junction-runner.ts` WebGPU/WebGL2 MRT, `viewport-benchmarks.ts` `Compare Piste A vs Piste B`, E2E `fastest-terrestrial` WebGL2 `.w` parity) |
| 2026-12-31 | pending approval | ENV-NODE-ORACLE + Chromium | `tests/generators/{cone-flat-junction,cone-flat-junction-dual-ring,terrestrial-corridor-surface}.test.ts`, `npm run test:coverage`, `npm run test:e2e` | PASS | Lot 14 (fix `coneFinalEcef` `C * N * 4` stride in Piste A/B + linear folded-paper saddle flare `2 * min(t, 1-t)`): `49 passed \| 3 skipped (52)` Vitest (`144 passed`), `17 passed` E2E |
