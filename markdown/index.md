# Shriveling world

The __shriveling world__ project aims at producing images of _geographical time-space_, using the third dimension. The word _shriveling_ was introduced by Waldo Tobler in [his analysis](https://people.geog.ucsb.edu/~tobler/presentations/The-shriveling-world.pdf) of Mathis-L'Hostis time-space relief images, to describe the complex contraction process suggested by the model. The project consists in:

- A [scientific blog](https://timespace.hypotheses.org/) containing principles, reflections, references and images related to the project
- The **Vue 3 + GPGPU-first** interactive web application (WebGPU & WebGL2 compute profiles, Three.js & Babylon.js 3D renderers, 33 modular compute generators orchestrated by `CoreOrchestrator`, and an interactive full-screen **Pipeline / DAG** inspector)
- A [users forum](https://github.com/theworldisnotflat/shriveling_world/discussions)

For citation please refer to [L’Hostis, A.; Abdou, F. _What is the Shape of Geographical Time-Space? A Three Dimensional Model made of Curves and Cones_. Int. J. Geo-Inf. 2021, 10(5), 340](https://doi.org/10.3390/ijgi10050340).

<img alt="Chinese geographical time space in 2014" src="https://neocarto.hypotheses.org/files/2021/04/f_Chine_v06.png" width="600">

This is the first representation of _geographical time-space_ with cones and curves, produced by the application __Shriveling world__ with post-treatments in [Blender](https://www.blender.org), applied to China and Taiwan.

## Current Architecture

- **Framework-independent Scientific Core (`src/core/`, `src/compute/`)**: `CoreOrchestrator` discovers the 33 generator manifests, builds the validated DAG (with radio-style `variantGroup` selection), chains contiguous GPU islands (`WebGPU` / `WebGL2`, with automatic `WebGPU -> WebGL2` fallback), and replays minimal dirty subgraphs.
- **Interactive Pipeline / DAG Tab**: Explains every generator with plain-language scientific documentation and SVG diagrams (hover summary on non-variant nodes, left-click documentation modal, right-click context menu on variant groups).
- **GTS Modes & Analysis**: Supports `Road-only`, `Saddles from fast terrestrial modes` (4 profiles + GPU stencil masking), `Cone slope by fastest terrestrial mode` (Piste A V-fold & Piste B dual-ring), `Global MDS (GTS preserving)` & `City-Centered GTS` anamorphosis, 7 cartographic projections, temporal animation, 2D cross-section, and `.png` / `.glb` / `.zip` (OBJ) / `.json` exports.

## Licence

As an open science initiative the project follows the [GNU General Public License v3.0](https://github.com/theworldisnotflat/shriveling_world/blob/master/LICENSE) rules.
