# Developer Architecture Overview (`markdown/devdoc`)

> Updated for the **Vue 3 + GPGPU-first** architecture (`LOT-1`–`LOT-26`). For the complete normative implementation contracts, see `docs/gpgpu-first/detailed-specification.md` and `DEVELOPER.md`.

## Core Principles

- **Single Orchestrator Authority (`src/core/orchestrator/`)**: `CoreOrchestrator` discovers all **33 generators** under `src/compute/generators/<id>/`, validates `manifest.json` (including `variantGroup` and `documentation` fields), builds the topological DAG, and executes dirty subgraphs via `replayNow()`.
- **Compute Framework (`src/compute/gpuFramework/`)**: Unifies `WebGPU` compute shaders (`shaders/webgpu.wgsl`) and `WebGL2` GPGPU fragment passes (`shaders/webgl2.frag`) with GPU-island chaining and automatic `webgpu -> webgl2` fallback.
- **Renderer Adapters (`src/scene/three/`, `src/scene/babylon/`)**: Pure display boundaries implementing the 7 cartographic projections and GPU stencil saddle occlusion.
- **Main parameter $\alpha$**: Determines the slope of cones based on $\alpha_m(y) = \arccos(v_m / S_{\max}(y))$ (`-1` sentinel when inactive or ignored).

## From a Transport Network to 3D Geographical Time-Space Objects

- **Prepared Graph (`src/core/data/`, `edge-transport-atlas`)**: Separates aerial curve edges from CSR-indexed terrestrial links per city.
- **Curves (`curve-geometry`, `terrestrial-arcs`)**: Evaluates 3D Bézier aerial arcs and smooth or 1-midpoint broken terrestrial arcs aligned with cone slopes.
- **Cones & GTS Junctions (`raw-cones`, `cone-intersections-*`, `cone-geometry`, `cone-fast-subclip`, `cone-flat-junction*`, `cone-seam-stitch`)**: Computes unclipped rims, O(7) or Exhaustive intersections, national border clipping (`tPaysRadians`), fast-cone subclipping, and flat-to-steep GTS junctions (Piste A V-fold or Piste B dual-ring).

## Data Model

![data model](../assets/data_model_v11.svg)
