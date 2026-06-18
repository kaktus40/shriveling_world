# Developer Guide: Shriveling World (Migration)

This guide provides technical entry points for understanding the project architecture and navigating the documentation following the migration to WebGPU/WebGL2.

## 1. Architectural Overview
The system relies on a staged compute pipeline (`src/lib/compute/`) to process geographical time-space data.

- **Frontend/Orchestration**: `src/lib/application/app/` manages scene rendering and UI interaction.
- **Compute Pipeline**: `src/lib/compute/` handles GPU (WebGPU/WebGL2) and CPU fallback computation.
- **Data Model**: `src/lib/domain/` defines data structures and precomputation logic.

## 2. Documentation Map (`docs/`)

Refer to these documents for deep dives:

| Category | Document |
| :--- | :--- |
| **Data Cartography** | `docs/detailed_data_cartography.md` |
| **Project Conformity** | `docs/todo_conformity_cartography.md` |
| **Data Flow** | `docs/dataflow-dataset-to-render.md` |
| **Core Architecture** | `docs/cone-intersection-architecture.md` |
| **Renderer Evaluation** | `docs/renderer-evaluation.md` |

## 3. Key Technical Concepts
- **Compute Backend**: The system supports `webgpu`, `webgl2` (fallback), and `cpu` (reference/sync) backends.
- **Warming**: `src/lib/compute/webgpu/warming.ts` manages asynchronous yearly data precomputation.
- **Renderer**: Uses direct buffer linkage (`VertexBuffer`) to avoid CPU-GPU copies.

## 4. Getting Started
1. Install dependencies: `npm install`
2. Run development: `npm run dev`
3. Run tests: `npm run test` (Vitest for backend/integration)
