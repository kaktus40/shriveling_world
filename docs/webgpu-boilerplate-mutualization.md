# WebGPU Boilerplate Mutualization Proposal

This document proposes a small "twgl-like" helper layer for the WebGPU side of the compute stack.

## Goal

Reduce repetitive WebGPU boilerplate while keeping the execution model explicit.

The target is not to hide WebGPU behind a generic runtime. The target is to remove repetitive code for:

- buffer creation;
- shader module creation;
- pipeline creation;
- bind group creation;
- dispatch and readback;
- resource caching.

## Principle

The shared layer must contain declarations and builders, not business logic.

The following should remain backend-specific:

- the actual WGSL shader code;
- the pass semantics;
- the stage replay rules;
- the backend lifecycle;
- the validation strategy;
- the shape of the final compute outputs.

## Recommended Split

### Shared contracts

Keep the existing canonical contracts in the shared compute layer.

These contracts already carry:

- stage names;
- profiles;
- replay rules;
- buffer layouts;
- projection mix parameters;
- yearly cache inputs;
- final restriction modes.

### WebGPU helper layer

Add a small helper layer under a shared GPU-oriented folder, for example:

- `src/lib/compute/gpu/`
- or `src/lib/compute/shared/gpu/`

The naming should stay stable and generic. I would avoid putting these helpers inside a WebGPU-only folder if they are meant to express reusable GPU patterns.

## Proposed API

### 1. Buffer contracts

Create a helper that wraps buffer metadata and creation.

Proposed shape:

```ts
type GpuBufferKind = 'storage' | 'uniform' | 'readback' | 'staging';

interface GpuBufferContract {
  name: string;
  kind: GpuBufferKind;
  sizeBytes: number;
  usage: number;
  notes?: readonly string[];
}
```

Helper responsibilities:

- create the buffer;
- validate size / usage;
- attach the contract for diagnostics;
- optionally cache the allocation by key.

### 2. Shader module contracts

Create a helper that turns one or more shader sources into a cached module bundle.

Proposed shape:

```ts
interface GpuShaderModuleContract {
  name: string;
  source: string;
  stage: 'compute' | 'vertex' | 'fragment';
  notes?: readonly string[];
}
```

Helper responsibilities:

- compile the module;
- cache it per device;
- keep source composition explicit;
- allow shared snippets such as math and projection snippets.

### 3. Pipeline contracts

Create a declarative pass descriptor.

Proposed shape:

```ts
interface GpuPassContract {
  name: string;
  stage: ComputeStage;
  workgroupSize: readonly [number, number, number];
  buffers: readonly GpuBufferContract[];
  shaders: readonly GpuShaderModuleContract[];
  notes?: readonly string[];
}
```

Helper responsibilities:

- build or cache the pipeline;
- build the bind group layout from the descriptor;
- expose the resource contract for diagnostics;
- keep the pass naming aligned with the stage matrix.

### 4. Bind group helpers

Create a helper that assembles bind groups from a compact declaration.

The contract should support:

- storage buffers;
- uniform buffers;
- sampled textures if needed later;
- nested resource bundles;
- explicit binding numbers.

This helper should be generic enough for the current cone, boundary, country, and curve passes.

### 5. Dispatch helper

Create a thin helper that executes one pass from a pipeline contract.

Proposed shape:

```ts
interface GpuDispatchRequest {
  passName: string;
  pipeline: GPUComputePipeline;
  bindGroup: GPUBindGroup;
  dispatch: readonly [number, number, number];
}
```

Helper responsibilities:

- begin the compute pass;
- bind the pipeline and group;
- dispatch;
- submit commands;
- optionally expose timing hooks.

### 6. Readback helper

Create a helper for common GPU readback paths.

Responsibilities:

- copy to a staging buffer;
- map asynchronously;
- return `Float32Array`, `Uint32Array`, or raw `ArrayBuffer`;
- validate expected length.

## What To Share Between WebGL2 And WebGPU

Do not try to share the whole execution layer.

Instead share:

- stage contracts;
- buffer layout metadata;
- projection uniform packing;
- final cone restriction encoding;
- readback validation logic;
- benchmark timing adaptation;
- diagnostic tagging;
- shader snippet generation where the math is identical.

This is the useful middle layer.

## What To Keep Separate

Keep these separate per backend:

- shader language source files;
- compilation APIs;
- uniform binding APIs;
- dispatch APIs;
- readback APIs;
- resource lifetime management;
- backend availability checks.

These differences matter for debugging and for browser compatibility.

## Suggested File Layout

If this mutualization is adopted, I would place it like this:

```text
src/lib/compute/
  gpu/
    contracts.ts
    buffer-contracts.ts
    pipeline-contracts.ts
    shader-contracts.ts
    dispatch.ts
    readback.ts
    resource-cache.ts
```

And keep the current backend folders thin:

```text
src/lib/compute/webgpu/
  backend.ts
  resources.ts
  passes/
```

## Migration Order

1. Extract the contracts already duplicated between passes.
2. Introduce buffer and shader helpers for the most repetitive pass.
3. Move only one pass first, likely `raw-cone-alphas` or `final-cones`.
4. Keep the current backend API stable while refactoring internals.
5. Add tests around the new helper contracts before expanding the refactor.

## Success Criteria

The refactor is successful if:

- pass code becomes shorter and more declarative;
- replay semantics remain unchanged;
- resource caching stays explicit;
- debug output becomes easier to read;
- WebGPU code is smaller without becoming opaque;
- WebGL2 can reuse only the contracts that truly make sense.

## Final Recommendation

Yes, a twgl-like helper layer is a good idea for WebGPU if it remains declarative and narrow.

The right design is a helper package for contracts, creation, caching, and dispatch, not a generic GPU abstraction that hides the real backend differences.
