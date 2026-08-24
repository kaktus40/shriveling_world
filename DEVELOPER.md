# Developer Guide: Shriveling World (Migration)

This guide provides technical entry points for understanding the project architecture and navigating the documentation following the migration to WebGPU/WebGL2.

## 1. Architectural Rationale
The migration objective was to move from CPU-bound computation to GPU-accelerated pipelines for static-town and cone generation, while keeping a clear reference path for validation.

- **Dual-Backend Strategy**:
    - `webgpu`: High-performance, asynchronous pipeline using compute kernels (Production).
    - `webgl2`: Fallback pipeline using `Transform Feedback` to mimic shader-based compute (Production).
- **GPU Selection**: Static-town nearest-neighbor selection is now fully computed on-GPU (WebGPU and WebGL2), adhering to the *dataset-fixed* principle where cone lengths are derived during precompute and not recomputed.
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
 | **Data Flow** | `docs/runtime/dataflow-dataset-to-render.md` |
| **Core Architecture** | `docs/domain/cones-pipeline-specification.md` |

## 4. Renderer Integration
The Babylon.js renderer is a passive consumer of ready-to-display geometry and does not participate in upstream compute. The country finalization follows the historical `GPUComputer.calculate()` persistence model: each GPU profile compiles its shader and allocates its buffers and static topology once per dataset (`prepare*Context`), then only rewrites uniforms and re-dispatches on replay (`run*Pass`). The result is currently read back to a `Float32Array` and injected with `updateVerticesData`.

A direct, zero-copy compute→mesh binding is blocked today because Babylon renders in WebGL while compute runs on a separate WebGPU device / WebGL2 context (no shared GPU resource). Lot R removes that wall by hosting compute on the renderer's own engine, one engine per profile (`WebGPUEngine` + `ComputeShader` + `StorageBuffer` for webgpu, `WebGL Engine` + transform-feedback for webgl2), with a local per-profile `ComputeBackend`. Specification: `docs/lot-r-specification.md`.

### Zero-copy fused-cones → final-cones (WebGL2)

Le passage `cone-intersections` → `final-cones` ne fait plus de readback CPU en mode `native`. Les données passent par `PIXEL_UNPACK_BUFFER` (buffer TF → texture RGBA32F) sans copie par le CPU. Le readback reste activé uniquement pour `benchmark:parity` afin de valider la parité CPU/GPU.

## 5. Getting Started
1. Install dependencies: `npm install`
2. Run development: `npm run dev`
3. Run tests: `npm run test:units` (Vitest for backend/integration)
