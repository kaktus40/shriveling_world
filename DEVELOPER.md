# Developer guide

## Status (blank-slate restart)

Legacy implementation and tests were removed intentionally. The TDD scaffold
now includes framework-independent contracts (`src/contracts/`), the L2/L3
orchestrator (`src/core/orchestrator/`: profile-bound creation, DAG validation,
named resource registry, 10-frame coalescing, minimal dirty-subgraph replay,
atomic publication without memory snapshots), L4 CSV ingestion + L5 strict
validation, and L6 preparation (`src/core/data/`: dialect/header detection,
file/line/column/value diagnostics, no silent row dropping, cityCode
uniqueness and referential checks, deterministic typed-array `preparedData`,
yearly speed equation, strict enrichment index, raw CSV release). `tests/`
contains atomic REQ-traceable placeholders for the remaining lots.

## Target architecture and module boundaries

```text
src/
  contracts/  L1 TypeScript/Valibot contracts (no runtime logic)
  core/
    data/         CSV ingestion, validation, preparedData, speed equation, enrichment index
    orchestrator/ profile-bound DAG, resources, coalescing, atomic replay
  compute/    generator contracts, catalogue, WebGPU/WebGL2/CPU-oracle paths
  geometry/   spherical/geo utilities (Delaunator isolated here)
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
- Dataset loading is not cancellable; failures produce explicit error states
  with no silent partial publication.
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
  `src/contracts/**/*.ts` for L1; `src/core/**/*.ts` coverage is reported
  without a blocking global threshold until the runtime exists, then must not
  regress without justification.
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
