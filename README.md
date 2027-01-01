# Shriveling World

This repository is a blank-slate GPGPU-first rebuild of the interactive
geographical time-space visualization. The target application uses Vue 3 + Vite.
The scientific core is framework-independent; Babylon.js and Three.js are
rendering adapters, and WebGPU/WebGL2 are compute profiles.

## Current status

- Legacy implementation and tests were removed intentionally. Tooling was kept.
- Specifications and test notebooks are aligned on the generator package
  architecture (`manifest.json` + uniform `index.ts` entry point + shaders for
  GPU/hybrid kinds, `gpuFramework`, and split geometry/projection stages).
- **All work lots (`L1-CONTRACTS` through `L27-DOCS`, plus post-rebuild evolution lots `LOT-1` through `LOT-26`) are complete**: `src/contracts/` (100% coverage), `src/core/orchestrator/` (single-authority DAG discovery, `variantGroup` radio-group orchestration, `getDagSnapshot()`, `replayNow()`, automatic GPU-island chaining, `webgpu -> webgl2` fallback), `src/core/data/`, `src/workers/` (`dataset` + `query`), `src/geometry/`, `src/compute/gpuFramework/` (`webgpu` + `webgl2`), `src/compute/benchmarks/` (`cone-parity-bench`, `parity-20-campaign`, `perf-5000-bench` with per-generator timings), `src/scene/` (`zero-copy`, `adapter`, `babylon`, `three`), `src/ui/` + `src/App.vue` (including full-screen 2nd-position `Pipeline / DAG` tab with hover summaries, left-click scientific modals, and right-click variant switching), all **33 generator packages** (each with `manifest.json`, `README.md` + SVG diagram, and self-contained GPU/CPU runners), parity/perf campaigns (`66/66` test files, `240/240` tests), and the unified Documentation Portal (`npm run doc`) are in place.

## Canonical documentation

- [`docs/gpgpu-first/general-specification.md`](docs/gpgpu-first/general-specification.md) — single normative general specification.
- [`docs/gpgpu-first/detailed-specification.md`](docs/gpgpu-first/detailed-specification.md) — numbered requirements, full generator contracts, diagrams, traceability.
- [`docs/gpgpu-first/work-breakdown.md`](docs/gpgpu-first/work-breakdown.md) — TDD-first work lots (checkboxes).
- [`docs/gpgpu-first/automated-test-notebook.md`](docs/gpgpu-first/automated-test-notebook.md) — automated/parity/performance test notebook.
- [`docs/gpgpu-first/manual-visual-test-notebook.md`](docs/gpgpu-first/manual-visual-test-notebook.md) — manual visual regression notebook.
- [`docs/gpgpu-first/generators-visual-guide.md`](docs/gpgpu-first/generators-visual-guide.md) — zero-prerequisite visual guide to the compute generators (diagrams, inputs/outputs, formulas).

## Development

```bash
npm install
npm run dev
```

Checks:

```bash
npm run check            # typecheck + Biome lint + Vitest
npm test
npm run test:coverage    # 100% threshold on src/contracts once L1 lands
npm run test:e2e         # Playwright Chromium E2E suite
npm run bench:browser    # Real browser B1/B2/B3 benchmarks (BENCH_BROWSER=chromium|firefox)
npm run doc              # Generate unified Documentation Portal (specs, guides, 33 generators, TSDoc)
npm run doc:view         # Generate and serve Documentation Portal locally at http://127.0.0.1:4174/
npm run docs:tsdoc       # Generate static TSDoc HTML API reference into docs/api/
npm run build            # prepare datasets + static Vite build
npm run build:pages      # prepare datasets + Vite build + unified Documentation Portal in dist/docs/
```

### GitHub Pages and datasets

The tracked `datasets/` folder is the source of truth and is preserved.
`npm run prepare:datasets` publishes it into `public/datasets/` in two formats:
raw files (`datasets/raw/`) and legacy zipped blobs (`datasets/legacy/`,
compatible with the historical format). Generated test datasets are never
published. `npm run build:pages` runs the same preparation plus Vite build;
`VITE_BASE_PATH` sets the static base path (for example `/shriveling_world/`).
The GitHub Actions workflow publishes `dist/` (including `dist/docs/` TSDoc)
to GitHub Pages on pushes to `master` or `app-fluidity-rebuild`.

### Interactive features

- **Layout**: full-width top year slider, right-side transparent vertical
  projection-blend bar (`0%` top to `100%` bottom), and left-side
  hover-expanding icon-tab drawer (`General`, `Pipeline / DAG`, `Cones & Borders`,
  `Layers & Arcs`, `Cities`, `Export`).
- **Angle Protractor (`src/ui/AngleProtractor.vue`)**: draggable, rotatable,
  and proportionally scalable cone-angle protractor with adjustable `α` slider,
  speed ratio, and active transport-mode speed tooltip.
- **Time-Space Scale & Arcs Legend (`src/ui/TimeSpaceScale.vue`, `src/ui/ArcsLegend.vue`)**:
  draggable, rotatable, and resizable (`⤡`) zoom-reactive time-space scale bar graduated in hours/minutes
  from `SMax`, and draggable semi-transparent active-arcs legend (both toggleable).
- **Cones, Saddles & Arcs**: selectable `coneShapeMode` (`Road-only`, `Saddles from fast terrestrial modes` with 4 `Saddle Profile` modes, saddle texture/color/width, angular city-node transitions, cone-intersection clamping, and `coneFacetCount` transverse resolution, or `Cone slope by fastest terrestrial mode` with engulfed-cone gap filling), continuous `tPays` border interpolation + 3-cone `cone-seam-stitch`, `SMax`/`SRoad`/`SpeedRatio: x ...` summary, per-mode `Smooth`/`Broken`/`Ignore` (excluding ignored modes from `SMax` and model), `curvePointsPerCurve` (`6..64`), `arcThickness` (`1..50`, `100 m` radius step + endpoint spheres matching tube facets), `cameraMode` (`Orthographic` default vs `Perspective`), and `countries` deselected by default.
- **Validation, Analysis & Export**: lenient CSV loading records annulled/repaired rows
  as warnings exportable as `<dataset>-validation-report.txt`, alongside
  `YearBadge` + `Play / Pause` temporal animation, `CrossSection2D` (visual 2-city vertical profile),
  `Pipeline / DAG` interactive left-to-right graph visualization & click-to-switch variant groups (`src/ui/PipelineDagTab.vue`),
  `coneOpacity` with saddle occlusion masking (`a_saddleMask`),
  `1x`/`2x`/`4x` PNG publication export (`CC-BY — Software: F. Abdou | Data: A. L'Hostis`),
  `.json` article presets, and `.glb` / `.zip` (OBJ) 3D scene export.

## Project context

The __shriveling world__ project aims at producing images of _geographical
time-space_, using the third dimension. The word _shriveling_ was introduced by
Waldo Tobler in his analysis of Mathis-L'Hostis time-space relief images.

For citation please refer to L'Hostis, A.; Abdou, F. _What is the Shape of
Geographical Time-Space? A Three Dimensional Model made of Curves and Cones_.
Int. J. Geo-Inf. 2021, 10(5), 340.
