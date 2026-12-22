# Developer guide

## Status (blank-slate restart)

Legacy implementation and tests were removed intentionally. The TDD scaffold
now includes framework-independent contracts (`src/contracts/`), the L2/L3
orchestrator (`src/core/orchestrator/`: profile-bound creation, DAG validation,
named resource registry, 10-frame coalescing, minimal dirty-subgraph replay,
atomic publication without memory snapshots), L4 CSV ingestion + L5 strict
validation, L6 preparation (`src/core/data/`: dialect/header detection,
file/line/column/value diagnostics, no silent row dropping, cityCode
uniqueness and referential checks, deterministic typed-array `preparedData`,
yearly speed equation, strict enrichment index, raw CSV release), and L7
dataset worker/loading (`src/workers/`: two-phase validate/prepare handler,
async client with in-process and browser transports, module Worker entry;
`src/core/data/dataset-controller.ts`: non-cancellable load/replace state
machine with ordered scene clear/publish and explicit errors), and L8 static
geometry generators (`src/geometry/`: spherical utilities and `nedBasis`;
`src/compute/`: `contour-nvectors`, `city-contour-index`, `country-tessellation`,
`static-city-matrices`, `cone-length-knn-base`, manifests and catalogue) are
implemented. `tests/` contains atomic REQ-traceable placeholders for the
remaining lots.

## Target architecture and module boundaries

```text
src/
  contracts/  L1 TypeScript/Valibot contracts (no runtime logic)
  core/
    data/         CSV ingestion, validation, preparedData, speed equation, enrichment index, dataset controller
    orchestrator/ profile-bound DAG, resources, coalescing, atomic replay
  workers/      dataset worker handler/client/transports, browser module Worker entry
  compute/    ordered catalogue, shared readers, and generator folders
    generators/<generator-id>/
      manifest.json|yaml|toml  capability manifest (inputs/outputs/deps/bindings)
      index.ts                 uniform entry point: manifest + lifecycle factory
      generator.ts             shared/CPU implementation (when present)
      shaders/                 webgpu.wgsl / webgl2.* for gpu/hybrid generators
  geometry/   spherical/geo utilities and Delaunator-backed helpers
  workers/    dataset and query worker boundaries
  scene/
    babylon/  Babylon.js adapter
    three/    Three.js adapter
  main.ts     minimal static entry (L1 placeholder only)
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

## Data flow and lifecycle

```mermaid
flowchart LR
  CSV[datasets/ CSV + GeoJSON] --> Worker[Dataset worker\nparse/validate/prepare]
  Worker --> Prepared[preparedData\ncompact + indexed]
  Prepared --> Orch[Core orchestrator\nprofile-bound DAG]
  Orch --> GpuCompute[GpuCompute\nWebGPU or WebGL2]
  Orch --> Published[Published output handles]
  Published --> Adapters[Babylon / Three adapters]
  Published --> UI[Read-only getters/facades\nsearch/select/inspect]
```

- One operational dataset; no `datasetVersion`. Dataset replacement clears old
  scene resources after structural validation succeeds.
- Raw CSV text is released after successful preparation unless debug retention
  is explicitly enabled (`retainRawCsv`); `retainedRawCsvBytes()` reports `0`
  when released.
- L6 preparation (`src/core/data/prepared-data.ts`, `speed-equation.ts`,
  `enrichment-index.ts`): cities/modes sorted by code with dense indices;
  coordinates in radians, speeds in m/s (typed arrays); `lastYear` is the max
  across speed years and network bounds; empty `eYearEnd` defaults to
  `lastYear`; speed years must be unique; enrichment tables join strictly on
  `cityCode` (+`year` when present), reject duplicate keys/unknown cities, and
  expose compact CSR lookups (`enrichmentRowsForCity`).
- L7 dataset worker/loading (`src/workers/dataset-worker.ts`,
  `dataset-client.ts`, `dataset.worker.ts`, `src/core/data/dataset-controller.ts`):
  `validate` classifies/parses/validates and returns explicit diagnostics;
  `prepare` normalizes, indexes enrichments, and releases pending raw CSV;
  the controller keeps the previous dataset during validation, clears scene
  resources after validation before preparation, publishes atomically only on
  success, rejects concurrent loads (no cancel API), and reports explicit
  error state (`phase` + diagnostics in `DataError.details`). Pending requests
  are discarded on scene-clear failure/dispose or after an inactivity timeout
  (default 30 s). Progress phases (`classify`, `parse`, `validate`, `prepare`,
  `enrichment`) are exposed via validate/prepare callbacks and controller
  `onProgress`; prepared typed-array buffers are transferred with `Transferable`
  buffers (`collectDatasetTransferables`). Identifier/year cells are validated
  as signed int32 from L5 onward (`parseStrictInt32`).
  `VITE_ENABLE_SMOKE_HOOK=true` installs `window.__SHRIVELING_SMOKE__`
  (`smoke-hook.ts`) for real-Worker E2E.
- L8 static geometry generators (`src/geometry/sphere.ts`,
  `src/compute/generators/*.ts`, `src/compute/catalog.ts`):
  `contour-nvectors` extracts GeoJSON Polygon/MultiPolygon rings (strips the
  GeoJSON closing duplicate; lower-level ring builder rejects closed rings),
  densifies by `maxSegmentRad`, and emits unit ECEF `contourPoints` stride 4
  `[x,y,z,contourIndex]` + `contourMeta`; `city-contour-index` uses spherical
  winding with boundary inclusion (epsilon 1e-12) and spherical-cap prefilter
  to return the first containing contour or `-1`; `country-tessellation` uses a
  local azimuthal equidistant frame, offset lattice `spacing`, Delaunator, and
  centroid filtering against exterior rings/holes to emit unit ECEF topology
  (`vertices` stride 3, `indices`, counts). Manifests and deterministic DAG
  catalogue are exposed from `src/compute/`.
- L9 static city matrices and KNN base (`src/compute/generators/static-city-matrices.ts`,
  `src/compute/generators/knn-base.ts`, `src/geometry/sphere.ts`):
  `static-city-matrices` emits column-major NED->ECEF `mat4` per city
  (`Float64Array` stride 16, columns `N, E, D, summit`); `cone-length-knn-base`
  streams exhaustive city pairs (no persistent dense pairwise table), computes
  `theta` and local-NED azimuth, quantizes unsigned 32-bit `azimuthBits`
  (`floor(normalize(azimuth)/(2*pi) * 2^32)`), sorts sector candidates by
  `(distanceRadians, azimuthBits, destinationCityIndex)`, and writes a compact
  fixed-stride `cityCount * neighborLimit` spiral pool (`counts`,
  `destinationCityIndex`, `distanceRadians`, `azimuthRadians`, `azimuthBits`,
  `sectorIndices`). `neighborLimit = min(cityCount - 1, 100)` caps supplied
  limits; `maxSectors` defaults to 36; `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)`
  with `R` derived from the matrix summit length. Matrices are read into flat
  typed-array tables, pair metrics are computed inline without per-pair objects,
  and bounded per-sector max-heaps are used only when sectors can overflow
  (`maxSectors * neighborLimit < cityCount - 1`).
- Target generator package layout (`L11-GEN-PACKAGES`, pending):
  each generator becomes a folder `src/compute/generators/<generator-id>/`
  with one manifest file (`manifest.json`, `manifest.yaml`/`.yml`, or
  `manifest.toml`), a uniform `index.ts` entry point exporting the manifest
  and lifecycle factory (`init`/`run`/`dispose`), optional shared/CPU code,
  and profile shaders under `shaders/` for `gpu`/`hybrid` generators. On
  `ShrivelingCore`/session creation the core reads all manifests to build the
  DAG, then instantiates generators and calls `init(context)` in DAG
  topological order before any `run()`; `init` failure disposes initialized
  generators in reverse order and fails creation. Existing L8–L10 generators
  are still flat `.ts` files until that lot lands.
- L10 annual tables, edge atlas, and border raycast
  (`src/compute/matrix-cities.ts`,
  `src/compute/generators/speed-alpha-table.ts`,
  `src/compute/generators/edge-transport-atlas.ts`,
  `src/compute/generators/border-raycast-tpays.ts`): `speed-alpha-table`
  evaluates yearly speeds over an inclusive year span, clamps active
  terrestrial modes slower than Road, writes year-major `modeSpeedMps` /
  `modeAlpha` (`INACTIVE_ALPHA = -1` for inactive modes), and emits annual
  globals (`vmaxMps`, `roadModeIndex`, `roadAlpha` with `pi/2` fallback,
  `terrestrialMinAlpha`, `clampedCounts`); `yearSpanFromPrepared` derives the
  span. `edge-transport-atlas` validates references/year bounds, sorts by
  `(origin, destination, mode, sourceOrder)`, packs years (low16/high16), and
  emits typed azimuth/theta/azimuthBits tables plus per-city `offsets`/`counts`.
  `border-raycast-tpays` precomputes flat contour edge tables, intersects each
  city/azimuth great-circle ray plane with contour edges, keeps the nearest
  valid forward-side intersection in radians, and returns `+Infinity` when none
  exists (optional `cityContourIndex` restricts each city to one contour).
  Matrices are read through the shared `readMatrixCities` helper used by KNN.
- Dataset loading is not cancellable; failures produce explicit error states
  with no silent partial publication. `dispose()` records scene-cleanup
  failures as `RUNTIME_FAILURE` without throwing.
- Profile (`webgpu` | `webgl2` | `auto`) is chosen when the orchestrator is
  created; changing profile creates a new orchestrator and `GpuCompute`.
- Model/scene changes coalesce for 10 frames; query worker debounces 250 ms.
- No global memory snapshot copies: published output references/handles are
  switched atomically; read-only facades query compact prepared structures
  (e.g. `city.transportNet(year)`).
- Zero-copy GPU-to-renderer sharing is best-effort per renderer/profile and
  must be tested before being required.
- No production GPU readback for render data; test/debug readback only.

## TDD and coverage conventions

- One atomic REQ-traceable test minimum per `REQ-*` (level U/I/E2E/B/M as
  appropriate), grouped in `tests/core|data|orchestrator|gpu|ui/*.test.ts`
  with `describe("REQ-...")`.
- Start each lot's tests RED (failing assertion) before implementation, then
  GREEN.
- Coverage: `npm run test:coverage` uses Vitest v8, with a 100% threshold on
  `src/contracts/**/*.ts` for L1; `src/core/**/*.ts` and the worker protocol
  primitives (`src/workers/dataset-worker.ts`, `dataset-client.ts`) are
  reported without a blocking global threshold until the runtime exists, then
  must not regress without justification. Browser-only entries
  (`dataset.worker.ts`, `smoke-hook.ts`) are exercised by Playwright E2E.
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
npm run build            # prepare:datasets + vite build
npm run build:pages      # VITE_BASE_PATH=/<repo>/ npm run build:pages
npm run prepare:datasets
```

The `datasets/` source folder is preserved. `npm run prepare:datasets` creates
`public/datasets/raw/` (raw files) and `public/datasets/legacy/` (zipped blobs
matching the historical format) plus `datasets.json`; generated Git output is
ignored.

## Canonical docs

- `docs/refonte-gpgpu-first/specification-refonte-gpgpu-first.md`
- `docs/refonte-gpgpu-first/specification-detaillee-exigences.md`
- `docs/refonte-gpgpu-first/lotissement-travaux.md`
- `docs/refonte-gpgpu-first/carnet-tests-refonte-gpgpu.md`
- `docs/refonte-gpgpu-first/carnet-tests-visuel-manuel.md`
