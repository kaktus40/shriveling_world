# Shriveling World

This repository is a blank-slate GPGPU-first rebuild of the interactive
geographical time-space visualization. The target application uses Vue 3 + Vite.
The scientific core is framework-independent; Babylon.js and Three.js are
rendering adapters, and WebGPU/WebGL2 are compute profiles.

## Current status

- Legacy implementation and tests were removed intentionally. Tooling was kept.
- Specifications and test notebooks are complete; TDD L1 contracts
  (`src/contracts/`), L2/L3 orchestrator (`src/core/orchestrator/`), L4 CSV
  ingestion and L5 strict validation, L6 preparation (`src/core/data/`:
  deterministic `preparedData`, yearly speed equation, enrichment index, raw
  CSV release), and L7 dataset worker/loading (`src/workers/`,
  `src/core/data/dataset-controller.ts`: two-phase validate/prepare with phase
  progress, transferable buffers, pending-request timeout, no partial
  publication, non-cancellable load/replace), L8 static geometry generators
  (`src/geometry/`, `src/compute/`: `contour-nvectors`, `city-contour-index`,
  `country-tessellation` with manifests and catalogue), L9 static city
  matrices + KNN base (`static-city-matrices`, `cone-length-knn-base` with
  spiral pool and `coneLengthMeters`), and L10 annual tables + edge atlas +
  border raycast (`speed-alpha-table`, `edge-transport-atlas`,
  `border-raycast-tpays`) are implemented with 124 passing Vitest tests and 43
  REQ-traceable `it.todo` placeholders. One Playwright E2E test covers dataset
  load through the browser module Worker and checks phase progress and
  transferred prepared arrays.
- Next lots: L11 generator package folders + manifest discovery/init at session
  creation, then scientific generators (L12+), GPU backends, scene adapters,
  and UI are not yet implemented.

## Canonical documentation

- [`docs/refonte-gpgpu-first/specification-refonte-gpgpu-first.md`](docs/refonte-gpgpu-first/specification-refonte-gpgpu-first.md) — single normative general specification.
- [`docs/refonte-gpgpu-first/specification-detaillee-exigences.md`](docs/refonte-gpgpu-first/specification-detaillee-exigences.md) — numbered requirements, full generator contracts, diagrams, traceability.
- [`docs/refonte-gpgpu-first/lotissement-travaux.md`](docs/refonte-gpgpu-first/lotissement-travaux.md) — TDD-first work lots (checkboxes).
- [`docs/refonte-gpgpu-first/carnet-tests-refonte-gpgpu.md`](docs/refonte-gpgpu-first/carnet-tests-refonte-gpgpu.md) — automated/parity/performance test notebook.
- [`docs/refonte-gpgpu-first/carnet-tests-visuel-manuel.md`](docs/refonte-gpgpu-first/carnet-tests-visuel-manuel.md) — manual visual regression notebook.

## Development

```bash
npm install
npm run dev
```

Checks:

```bash
npm run check            # typecheck + Biome lint + Vitest
npm test
npm run test:coverage    # 100% threshold on src/contracts
npm run build            # prepare datasets + static Vite build
```

### GitHub Pages and datasets

The tracked `datasets/` folder is the source of truth and is preserved.
`npm run prepare:datasets` publishes it into `public/datasets/` in two formats:
raw files (`datasets/raw/`) and legacy zipped blobs (`datasets/legacy/`,
compatible with the historical format). Generated test datasets are never
published. `npm run build:pages` runs the same preparation plus Vite build;
`VITE_BASE_PATH` sets the static base path (for example `/shriveling_world/`).
The GitHub Actions workflow publishes `dist/` to GitHub Pages.

## Project context

The __shriveling world__ project aims at producing images of _geographical
time-space_, using the third dimension. The word _shriveling_ was introduced by
Waldo Tobler in his analysis of Mathis-L'Hostis time-space relief images.

For citation please refer to L'Hostis, A.; Abdou, F. _What is the Shape of
Geographical Time-Space? A Three Dimensional Model made of Curves and Cones_.
Int. J. Geo-Inf. 2021, 10(5), 340.
