# Automated Test and Benchmark Notebook — GPGPU-first Rebuild

## 1. Purpose

This notebook defines automated tests (unit, integration, parity, performance,
E2E) for the rebuild. It is aligned with:

- `specification-refonte-gpgpu-first.md` (single general normative specification)
- `specification-detaillee-exigences.md` (detailed numbered REQ)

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
| FX-CSV-VALID | Minimal valid CSV/GeoJSON | parsing/normalization unit tests | TODO |
| FX-CSV-INVALID | Structural errors (line/column/value) | validation diagnostics | TODO |
| FX-CSV-DIALECT | Ambiguous delimiters/quotes | dialect detection | TODO |
| FX-ENRICH | Enrichment tables + duplicates/unknown refs | enrichment index/queryer | TODO |
| DS-PARITY-20 | 20 cities, seed 42, 4 quadrants, <= 40 links/city | CPU/WebGL2/WebGPU parity | TODO |
| DS-PERF-5000 | 5000 cities, seed 42, 4 quadrants, <= 40 links/city | WebGPU/WebGL2 perf | TODO |
| FX-EDGE-CASES | Antipodes, azimuth boundaries, empty sectors, ties | KNN/O7/intersections | TODO |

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
| REQ-SYS-001 | E2E | T-REQ-SYS-001-E01 | DS-PARITY-20 | Full parity flow (load, year, projection, search/select, render) passes | functional | NOT RUN |
| REQ-SYS-002 | U | T-REQ-SYS-002-U01 | N/A | Core imports no Vue/DOM/Babylon/Three | 0 banned imports | NOT RUN |
| REQ-SYS-003 | I | T-REQ-SYS-003-I01 | DS-PARITY-20 | Adapters consume published outputs only | 0 domain computations | NOT RUN |
| REQ-SYS-004 | B | T-REQ-SYS-004-B01 | DS-PARITY-20 / DS-PERF-5000 | Dirty-to-coherent-display measured | < 100 ms target | NOT RUN |
| REQ-SYS-005 | I | T-REQ-SYS-005-I01 | N/A | Lot cannot be checked without tests/docs/checks | process verified | NOT RUN |
| REQ-CORE-001 | I | T-REQ-CORE-001-I01 | N/A | `createSession/dispose` clean | 0 active resources after dispose | NOT RUN |
| REQ-CORE-002 | I | T-REQ-CORE-002-I01 | DS-PARITY-20 | `loadDataset/replaceDataset` publish expected states | functional | NOT RUN |
| REQ-CORE-003 | U | T-REQ-CORE-003-U01 | FX-CSV-VALID | Params/year/projection validation | strict validation | NOT RUN |
| REQ-CORE-004 | I | T-REQ-CORE-004-I01 | DS-PARITY-20 | select/focus/search/inspection consistent | stable IDs | NOT RUN |
| REQ-CORE-005 | U | T-REQ-CORE-005-U01 | N/A | Typed ordered events | order/payload match | NOT RUN |
| REQ-CORE-006 | U | T-REQ-CORE-006-U01 | N/A | Read-only getters/facades on compact data; no mutable buffers or global snapshot | API type/contract | NOT RUN |
| REQ-DATA-001 | U | T-REQ-DATA-001-U02 | manifest fixtures | Required CSVs + optional GeoJSON/enrichments classified | valid schema | PASS (L4) |
| REQ-DATA-002 | U | T-REQ-DATA-002-U02 | CSV error fixtures | Structural error reports file/line/column/value | exact | PASS (L4) |
| REQ-DATA-003 | U | T-REQ-DATA-003-U02 | CSV fixtures | No silent structural coercion or row drop | 0 invalid rows accepted | PASS (L4) |
| REQ-DATA-004 | U | T-REQ-DATA-004-U03 | ambiguous CSV fixture | Ambiguous dialect blocks load + asks for explicit config | DATASET_AMBIGUOUS_DIALECT | PASS (L4) |
| REQ-DATA-005 | U | T-REQ-DATA-005-U02 | CSV fixtures | Unique `cityCode` + resolved references | exact diagnostics | PASS (L5) |
| REQ-DATA-006 | U | T-REQ-DATA-006-U01 | FX-CSV-VALID | Deterministic `preparedData` normalization | identical outputs | PASS (L6) |
| REQ-DATA-007 | U | T-REQ-DATA-007-U01 | speed series fixture | Historical yearly speed equation | 1e-6 | PASS (L6) |
| REQ-DATA-008 | I | T-REQ-DATA-008-I01 | DS-PARITY-20 | Old scene kept until structural validation, then clean swap | 0 mixed primitives | PASS (L7) |
| REQ-DATA-009 | I | T-REQ-DATA-009-I01 | FX-CSV-INVALID | Validation failure keeps old; prep failure leaves no partial scene | functional | PASS (L7) |
| REQ-DATA-010 | U | T-REQ-DATA-010-U01 | N/A | No cancel API | contract | PASS (L7) |
| REQ-DATA-011 | U | T-REQ-DATA-011-U01 | DS-PARITY-20 | Raw CSV text released after successful preparation | memory hook | PASS (L6) |
| REQ-ORCH-001 | I | T-REQ-ORCH-001-I01 | N/A | Profile bound at creation; profile change creates new orchestrator | distinct instance | PASS (L2) |
| REQ-ORCH-002 | U | T-REQ-ORCH-002-U01 | manifest fixtures | Manifest/DAG validation rejects cycles/missing inputs/type mismatch | expected error | PASS (L2) |
| REQ-ORCH-003 | U | T-REQ-ORCH-003-U01 | manifest fixtures | Named resources/bindings resolved by orchestrator | consistent handles | PASS (L2) |
| REQ-ORCH-004 | U | T-REQ-ORCH-004-U02 | manifest fixtures | Minimal dirty subgraph replay in topological order | expected generator set | PASS (L3) |
| REQ-ORCH-005 | U | T-REQ-ORCH-005-U02 | clock stub | 10-frame coalescing, latest params win | 1 replay / burst | PASS (L3) |
| REQ-ORCH-006 | I | T-REQ-ORCH-006-I01 | DS-PARITY-20 | Query worker 250 ms debounce, stale suppression | 0 stale result | NOT RUN |
| REQ-ORCH-007 | U | T-REQ-ORCH-007-U02 | fake generators | Atomic publication; staging discarded on mid-replay failure | no partial state | PASS (L3) |
| REQ-ORCH-008 | U | T-REQ-ORCH-008-U02 | fake generators | Only changed handles swapped; unchanged identity preserved | single publication | PASS (L3) |
| REQ-ORCH-009 | U | T-REQ-ORCH-009-U02 | fake generators | View-only interactions trigger no scientific replay | 0 generator runs | PASS (L3) |
| REQ-ORCH-010 | U | T-REQ-ORCH-010-U01 | generator folder fixtures | Discover/validate manifests (JSON/YAML/TOML) and build DAG at session creation | expected DAG / `MANIFEST_INVALID` | NOT RUN |
| REQ-ORCH-011 | U | T-REQ-ORCH-011-U01 | fake generator folders | Instantiate + init in DAG order before any run; init failure disposes reverse | recorded order / no partial session | NOT RUN |
| REQ-GPU-001 | I | T-REQ-GPU-001-I01 | DS-PARITY-20 | WebGPU and WebGL2 satisfy same generator contracts | parity by tolerance | NOT RUN |
| REQ-GPU-002 | I | T-REQ-GPU-002-I01 | DS-PARITY-20 | No production render-data readback | instrumentation | NOT RUN |
| REQ-GPU-003 | U | T-REQ-GPU-003-U01 | DS-PARITY-20 | Test/debug readback hooks enabled by mode | mode-gated | NOT RUN |
| REQ-GPU-004 | I | T-REQ-GPU-004-I01 | DS-PARITY-20 | Zero-copy tested per renderer/profile; documented fallback | support matrix | NOT RUN |
| REQ-GPU-005 | B | T-REQ-GPU-005-B01 | DS-PERF-5000 | Invariants + current annual payload only | bounded memory | NOT RUN |
| REQ-GPU-006 | I | T-REQ-GPU-006-I01 | DS-PARITY-20 | Release on replacement/dispose/ephemeral completion | 0 critical leak | NOT RUN |
| REQ-GPU-007 | U | T-REQ-GPU-007-U01 | manifest fixtures | Explicit resource location/ownership | validation | NOT RUN |
| REQ-GPU-008 | I | T-REQ-GPU-008-I01 | DS-PARITY-20 | `GpuCompute` create/cache/dispatch/dispose per profile | functional | NOT RUN |
| REQ-GPU-009 | U | T-REQ-GPU-009-U01 | N/A | `GpuCompute` timing/readback only in test/debug | mode-gated | NOT RUN |
| REQ-GPU-010 | I | T-REQ-GPU-010-I01 | N/A | `GpuCompute` recreated and old released on profile change | no leak | NOT RUN |
| REQ-UI-001 | E | T-REQ-UI-001-E01 | N/A | Explicit dataset/profile selection and load action | no autoload | NOT RUN |
| REQ-UI-002 | E | T-REQ-UI-002-E01 | FX-CSV-INVALID | Grouped diagnostics with file/line/column/value | visible and exact | NOT RUN |
| REQ-UI-003 | E | T-REQ-UI-003-E01 | DS-PARITY-20 | 3D globe + layers visible after load | visual/functional | NOT RUN |
| REQ-UI-004 | E | T-REQ-UI-004-E01 | DS-PARITY-20 | Year/projection/cone/curve/country/visibility controls | bounds/defaults | NOT RUN |
| REQ-UI-005 | E | T-REQ-UI-005-E01 | DS-PARITY-20 | Hover without camera move; click selects; explicit focus | exact behavior | NOT RUN |
| REQ-UI-006 | E | T-REQ-UI-006-E01 | DS-PARITY-20 | Selection persists across year/projection/view changes | refreshed inspection | NOT RUN |
| REQ-UI-007 | E | T-REQ-UI-007-E01 | DS-PARITY-20 | Async debounced search/filters, no stale result | latest wins | NOT RUN |

## 7. Generator contract matrix (REQ-GEN)

| REQ | Generator | Target test ID | Type | Oracle/profile | Expected result | Tolerance | Status |
|---|---|---|---|---|---|---|---|
| REQ-GEN-001 | csv-analysis | T-REQ-GEN-001-U01 | U | CPU/TS | Full parse + diagnostics | exact | NOT RUN |
| REQ-GEN-002 | dataset-normalization | T-REQ-GEN-002-U01 | U | CPU/TS | Deterministic sort/normalization/dense indices | exact | NOT RUN |
| REQ-GEN-003 | enrichment-index | T-REQ-GEN-003-U01 | U | CPU/TS | Strict `cityCode` join, no silent overwrite | exact | PASS (L6) |
| REQ-GEN-004 | contour-nvectors | T-REQ-GEN-004-U01 | U | CPU/TS | Open densified rings, ECEF unit vectors | 1e-6 | PASS (L8) |
| REQ-GEN-005 | city-contour-index | T-REQ-GEN-005-U01 | U | CPU/TS | Containing contour index or -1 | exact | PASS (L8) |
| REQ-GEN-006 | country-tessellation | T-REQ-GEN-006-U01 | U | CPU/TS | Stable topology, outside triangles excluded | valid topology | PASS (L8) |
| REQ-GEN-007 | static-city-matrices | T-REQ-GEN-007-U01 | U | CPU/TS oracle | NED->ECEF matrices | 1e-6 f64 / 1e-5 f32 | PASS (L9) |
| REQ-GEN-008 | cone-length-knn-base | T-REQ-GEN-008-U01 | U | CPU/TS oracle | Exhaustive scan, spiral KNN, `coneLengthMeters` | exact order / 1e-6 rad | PASS (L9) |
| REQ-GEN-008 | cone-length-knn-base | T-REQ-GEN-008-I01 | I | WebGPU/WebGL2 vs oracle | Parity of pool + length | exact order / angle tol. | NOT RUN |
| REQ-GEN-009 | knn-topology-regroup | T-REQ-GEN-009-U01 | U | CPU/TS | Factor-of-36 regroup, spiral preserved | exact | NOT RUN |
| REQ-GEN-010 | speed-alpha-table | T-REQ-GEN-010-U01 | U | CPU/TS | Yearly speeds, alpha, inactive sentinels | 1e-6 | PASS (L10) |
| REQ-GEN-011 | edge-transport-atlas | T-REQ-GEN-011-U01 | U | CPU/TS | Compact edge/year/mode atlas | exact | PASS (L10) |
| REQ-GEN-012 | border-raycast-tpays | T-REQ-GEN-012-U01 | U | CPU/TS oracle | `tPays` + infinity, azimuth side validity | 1e-6 rad | PASS (L10) |
| REQ-GEN-012 | border-raycast-tpays | T-REQ-GEN-012-I01 | I | WebGPU/WebGL2 vs oracle | Raycast parity | 1e-5 rad | NOT RUN |
| REQ-GEN-013 | cone-topology | T-REQ-GEN-013-U01 | U | CPU/TS | Shared index/UV topology | exact | NOT RUN |
| REQ-GEN-014 | raw-cones | T-REQ-GEN-014-U01 | U | CPU/TS oracle | Rim ECEF + alpha by ray | 1e-5 m / 1e-6 rad | NOT RUN |
| REQ-GEN-015 | cone-intersections-exhaustive | T-REQ-GEN-015-U01 | U | CPU/TS oracle | Exhaustive intersection reference | 1e-5 m | NOT RUN |
| REQ-GEN-015 | cone-intersections-exhaustive | T-REQ-GEN-015-I01 | I | WebGPU/WebGL2 vs oracle | Profile parity | 1e-4 m | NOT RUN |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-U01 | U | CPU/TS | O7 respects exhaustive contract | contract | NOT RUN |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-I01 | I | CPU/WebGPU/WebGL2 vs exhaustive | Parity including wrap/edges/ties/k/empty sectors | 1e-4 m + identical tie-break | NOT RUN |
| REQ-GEN-016 | cone-intersections-o7 | T-REQ-GEN-016-B01 | B | WebGPU/WebGL2 | Measured gain vs exhaustive | signed report | NOT RUN |
| REQ-GEN-017 | final-cone-geometry | T-REQ-GEN-017-U01 | U | CPU/TS oracle | Restriction raw/cones/countries/both + VI | 1e-5 m | NOT RUN |
| REQ-GEN-018 | curve-base-controls | T-REQ-GEN-018-U01 | U | CPU/TS | Deterministic A/B/P0_hat/Q0_hat | 1e-6 | NOT RUN |
| REQ-GEN-019 | curve-height-precompute | T-REQ-GEN-019-U01 | U | CPU/TS oracle | `L_target` from relative speed, solve `h`, `sr<=1 => h==0` | 1e-4 length / 1e-4 h | NOT RUN |
| REQ-GEN-020 | curve-topology | T-REQ-GEN-020-U01 | U | CPU/TS | Stable curve/tube topology | exact | NOT RUN |
| REQ-GEN-021 | annual-curve-geometry | T-REQ-GEN-021-U01 | U | CPU/TS oracle | Active projected curves + compaction | 1e-5 m | NOT RUN |
| REQ-GEN-022 | country-extrusion-projection | T-REQ-GEN-022-U01 | U | CPU/TS | Extrusion/projection preserving topology | 1e-5 | NOT RUN |
| REQ-GEN-023 | query-index-runtime | T-REQ-GEN-023-I01 | I | CPU worker | Deterministic search/inspection, no stale | functional | NOT RUN |
| REQ-GEN-024 | generator package layout | T-REQ-GEN-024-U01 | U | Node fixture folders | One manifest + uniform `index.ts` per folder, shaders inside folder for gpu/hybrid | exact layout/validation | NOT RUN |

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
- Metrics: min/median/max, p95 if available, GPU time, orchestration time, publish-to-visible time
- Indicative threshold: < 100 ms dirty-to-coherent display (document even if exceeded)

### B3 — Exhaustive vs O7

- Compare `REQ-GEN-015` vs `REQ-GEN-016` on `DS-PARITY-20` then `DS-PERF-5000`
- Require parity first, gain second
- Decision: keep O7 per profile only with measured gain and validated parity

## 9. Execution log (to fill)

| Date | Commit | Environment | Test IDs | Result | Notes |
|---|---|---|---|---|---|
| 2026-12-22 | ee82917d (L8) | NODE-ORACLE + Chromium E2E | T-REQ-GEN-004/005/006-Uxx, T-REQ-DATA-003-U09, T-REQ-DATA-009-I04, dataset-load E2E | PASS | L8 geometry generators (`contour-nvectors`, `city-contour-index`, `country-tessellation`) + L7 follow-up optimizations (duplicate speed-year validation diagnostic, safe dispose on scene-clear failure, smoke hook/E2E phase + transferred-array checks); 107 Vitest tests pass (48 REQ placeholders pending), 1 Playwright E2E pass |
| 2026-12-22 | TBD (L9 worktree) | NODE-ORACLE + Chromium E2E | T-REQ-GEN-007/008-Uxx, catalog DAG, dataset-load E2E | PASS | L9 `static-city-matrices` and `cone-length-knn-base` (exhaustive streamed pair scan, spiral pool, `azimuthBits`, `coneLengthMeters`); optimization pass: flat typed matrix tables, inline pair metrics, conditional bounded sector heaps, inline quantization, edge-branch tests (synthetic 1024-city benchmark best ~91.1 ms -> ~79.8 ms); 115 Vitest tests pass (46 REQ placeholders pending), 1 Playwright E2E pass |
| 2026-12-22 | TBD (L10 worktree) | NODE-ORACLE + Chromium E2E | T-REQ-GEN-010/011/012-Uxx, catalog DAG, dataset-load E2E | PASS | L10 `speed-alpha-table` (year-major speeds/alphas, Road clamp, inactive sentinel, `INACTIVE_ALPHA=-1`, `yearSpanFromPrepared`), `edge-transport-atlas` (sorted records, packed years, uint32 azimuth bits, city ranges), `border-raycast-tpays` (precomputed contour edge table, nearest valid forward-side intersection in radians, `+Infinity` fallback, optional city contour restriction); 124 Vitest tests pass (43 REQ placeholders pending), 1 Playwright E2E pass |
