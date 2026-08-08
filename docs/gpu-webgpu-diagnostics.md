# GPU diagnostics & WebGPU backend performance

## Summary

The phase-2 synthetic cone performance benchmark showed WebGPU taking
~4 000 ms per `dispatchFusedCones` call while WebGL2 took ~100 ms — a 40× gap.

Investigation revealed the bottleneck is **Babylon.js wrapper overhead**, not
GPU compute performance. Raw WebGPU (via Deno or Chromium's
`navigator.gpu`) achieves the same workload in **47 ms** — an 85× speedup.

## Root cause

`WebGpuConeGpuEngine` (in `src/lib/compute/backends/webgpu-cone.ts`) delegates
all GPU operations to Babylon.js wrappers:

- `StorageBuffer.read(offset, size, buffer, noDelay)` — Babylon creates a
  temporary `GPUBuffer` with `MAP_READ` usage, issues a `copyBufferToBuffer`
  (GPU→GPU copy of 27.5 MB), then calls `flushFramebuffer()` +
  `mapAsync()` + `getMappedRange()` + CPU `memcpy` + `unmap()` +
  `releaseBuffer()`. Each dispatch allocates and destroys a 27.5 MB buffer.

- `ComputeShader.dispatch()` — Babylon encodes a full
  `GPUComputePassEncoder` with bind-group lookups and pipeline management
  on every call, going through `engine.computeDispatch()` which wraps every
  step in JavaScript object allocations.

The raw WebGPU path (used in `static-town-runtime.ts:70`) bypasses these
wrappers with direct `device.createBuffer`, `encoder.copyBufferToBuffer`,
`buffer.mapAsync` calls — matching the 12 ms baseline we measured with a
standalone WebGPU test in Chromium.

## Key findings

### 1. Ozone platform — Wayland incompatibility with Vulkan

Chromium defaults to Wayland on this Arch Linux system. Wayland's surface
factory logs:

```
ERROR ui/ozone/platform/wayland/gpu/wayland_surface_factory.cc:249
  '--ozone-platform=wayland' is not compatible with Vulkan.
  Consider switching to '--ozone-platform=x11' or disabling Vulkan
```

**Fix:** Added `--ozone-platform=x11` to `playwright.browser.ts`
`BASE_CHROME_ARGS`. Under `xvfb-run`, X11 provides a compatible surface.

### 2. Vulkan ICD selection works

`VK_ICD_FILENAMES` propagates to Chromium's GPU process and Dawn (the WebGPU
implementation). Verified with device-limit probing:

| `VK_ICD_FILENAMES` | `maxStorageBufferBindingSize` | dispatch (cold) | readback (27.5 MB) |
|---|---|---|---|
| Default (all devices) | 2 147 483 644 (~2 GB) | 0.2 ms | 14.3 ms |
| NVIDIA only | 2 147 483 644 (~2 GB) | 0.3 ms | 12.0 ms |
| Intel only | 4 294 967 292 (~4 GB) | 18.7 ms | 73.4 ms |

Dawn picks the first discrete GPU (NVIDIA RTX 5060 Laptop GPU) by default.
With Intel forced, performance drops 7× (readback bottleneck).

### 3. `prime-run` is the preferred launcher

The npm script `benchmark:phase2:performance:gpu` already uses
`prime-run` (NVIDIA PRIME render offload) which sets
`__NV_PRIME_RENDER_OFFLOAD=1` and `__VK_LAYER_NV_optimus=NVIDIA_only`.
This is more reliable than setting `VK_ICD_FILENAMES` directly because the
optimus layer also handles driver library resolution.

### 4. Deno native WebGPU is viable

Deno 2.9 has built-in `navigator.gpu` support via `--unstable-webgpu` (or the
config file `deno.json` with `"unstable": ["webgpu"]`). No Chromium/Babylon.js
overhead. Test results for the same fused-cones workload (5 000 cities × 360
azimuth, 27.5 MB readback, two compute passes):

| Backend | Cold dispatch | Warm dispatch | Readback | Total |
|---|---|---|---|---|
| Raw WebGPU (Deno, NVIDIA) | 23.1 ms | 22.3 ms | 23.6 ms | **~47 ms** |
| Raw WebGPU (Deno, Intel) | 23.3 ms | — | 183.4 ms | **~162 ms** |
| Babylon.js (Chromium, NVIDIA) | — | — | — | **~4 000 ms** |

## Recommendation: hybrid Deno port

**Port the WebGPU benchmark path to Deno** using raw WebGPU API, keeping
WebGL2 benchmarks in Chromium (Deno does not support WebGL2).

### Rationale

- `static-town-runtime.ts` already demonstrates the raw WebGPU pattern:
  it accesses `engine._device` and uses `device.createBuffer`,
  `encoder.copyBufferToBuffer`, `buffer.mapAsync` directly.
- WGSL shaders are loaded as `?raw` text and compiled via
  `device.createComputePipelineAsync({ layout: 'auto' })` — no Babylon.js
  `ComputeShader` wrapper needed.
- CPU logic (`sortCityLinksByAzimuth`, `buildAnnualSortedConeLinks`,
  `buildConeIntersectionUniformBlock`, etc.) is pure TypeScript.

### What changes

1. Create `WebGpuRawConeEngine` implementing the `ConeGpuEngine` interface
   from `src/lib/compute/backends/cone-compute-backend.ts:98`, using
   `GPUDevice` / `GPUBuffer` / `GPUComputePipeline` directly instead of
   `BabylonEngine` / `StorageBuffer` / `ComputeShader`.

2. Add a Deno benchmark runner
   (`tests/e2e/benchmarks/phase2-synthetic-cone-deno.ts`) that:
   - Opens a `GPUAdapter` via `navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })`
   - Runs the same dataset / city-count / azimuth-sample-count configuration
   - Writes results to `benchmark/reports/phase2-synthetic-cone-performance.latest.json`

3. WebGL2 path: no change (stays in Playwright/Chromium).

### Estimated effort

~2–3 days: port the buffer-management and dispatch layer
(`webgpu-cone.ts`), ~600 LOC, reusing existing WGSL shaders and CPU logic
unchanged.

## Commandes de benchmark existantes

```bash
# WebGL2 + WebGPU (Chromium, software fallback — lent pour WebGPU)
npm run benchmark:phase2:performance

# WebGPU accéléré GPU (NVIDIA, via prime-run)
npm run benchmark:phase2:performance:gpu

# Parity (comparaison WebGPU vs WebGL2 — mêmes résultats)
npm run benchmark:phase2:parity

# Script de validation
npx tsx scripts/validate-shaders.ts
```
