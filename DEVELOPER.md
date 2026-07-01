# Developer Guide: Shriveling World (Migration)

This guide provides technical entry points for understanding the project architecture and navigating the documentation following the migration to WebGPU/WebGL2.

## 1. Architectural Rationale
The migration objective was to move from CPU-bound computation to GPU-accelerated pipelines while maintaining a resilient fallback strategy.

- **Triple-Backend Strategy**:
    - `webgpu`: High-performance, asynchronous pipeline using storage buffers (Production).
    - `webgl2`: Fallback pipeline using `Transform Feedback` to mimic shader-based compute (Production).
    - `cpu`: Restricted test-only oracle for validating numerical correctness (30-city limit enforcement).
- **Double-Buffering Discipline**: Essential for preventing read/write hazards on the GPU. Every compute pass writes to a `.back` buffer, and the renderer binds the `.front` buffer for stable display, swapped only when the compute pass completes.

## 2. Key Compute Components
- **`WarmingOrchestrator` (`src/lib/compute/webgpu/warming.ts`)**:
    - **Rationale**: Precomputes yearly data in the background (`requestIdleCallback`) to prevent jank during interaction.
    - **Integration**: Both WebGPU and WebGL2 backends query this cache before dispatching heavy GPU kernels.
- **Compute Kernel Pipeline**:
    - Kernels (e.g., `ciseled-cones`) are designed for massive parallelism. WGSL (WebGPU) and GLSL (WebGL2) source codes are managed in `src/lib/compute/kernels/` and orchestrated by backend-specific resource managers.

## 3. Documentation Map (`docs/`)

Refer to these documents for deep architectural dives:

| Category | Document |
| :--- | :--- |
| **Data Cartography** | `docs/detailed_data_cartography.md` |
| **Project Conformity** | `docs/todo_conformity_cartography.md` |
| **Data Flow** | `docs/dataflow-dataset-to-render.md` |
| **Core Architecture** | `docs/cone-intersection-architecture.md` |
| **Renderer Evaluation** | `docs/renderer-evaluation.md` |

## 4. Renderer Integration
The Babylon.js renderer is a passive consumer of ready-to-display geometry and does not participate in upstream compute. The country finalization follows the historical `GPUComputer.calculate()` persistence model: each GPU profile compiles its shader and allocates its buffers and static topology once per dataset (`prepare*Context`), then only rewrites uniforms and re-dispatches on replay (`run*Pass`). The result is currently read back to a `Float32Array` and injected with `updateVerticesData`; direct native-buffer linkage (`mesh.setVerticesBuffer` from a `GPUBuffer`/`WebGLBuffer`, accepting `GPUBuffer | WebGLBuffer` to stay backend-agnostic) is the next step, tracked as Lot P2, so the mechanism is validated on the country path before the cones reuse it.

## 5. Getting Started
1. Install dependencies: `npm install`
2. Run development: `npm run dev`
3. Run tests: `npm run test` (Vitest for backend/integration)
