# Deno WebGPU Benchmark Runner

Runs the phase-2 synthetic cone benchmark headlessly via Deno's WebGPU API, bypassing the browser entirely.

## Quick Start

```bash
deno run --allow-all tests/e2e/benchmarks/phase2-synthetic-cone-deno-bench.ts
```

Or via the npm script:

```bash
npm run benchmark:cones
```

## Requirements

- **Deno 2.x** with WebGPU support (enabled via `deno.json` `unstable` config)
- **GPU access** — the runner requires a physical or virtual GPU with WebGPU drivers.
- **Node.js** (only for dataset generation if the dataset doesn't already exist)

## CI Environment

### GitHub Actions (Ubuntu/Linux)

```yaml
steps:
  - uses: actions/checkout@v4
  - uses: denoland/setup-deno@v2
    with:
      deno-version: 2.x
  - uses: actions-rs/NULL_action # or denoland/setup-deno
  - name: Verify GPU
    run: |
      if [ -z "$VK_ICD_FILENAMES" ]; then
        echo "No GPU available, skipping Deno benchmark"
        exit 0
      fi
  - name: Run Deno cone benchmark
    run: deno run --allow-all tests/e2e/benchmarks/phase2-synthetic-cone-deno-bench.ts
```

### GPU Configuration

The runner uses the default GPU selected by the platform (Vulkan on Linux). To force a specific GPU:

- **NVIDIA only**: `export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/nvidia_icd.x86_64.json`
- **AMD only**: `export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/radeon_icd.x86_64.json`
- **Intel only**: `export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/intel_icd.x86_64.json`

### Headless GPU

In CI environments without a display or physical GPU, install a software Vulkan driver:

```bash
# SwiftShader (Google's software Vulkan implementation)
apt-get install -y libvk_swiftshader
export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/vk_swiftshader_icd.x86_64.json
```

## Architecture

### Shader Loading

Instead of importing WGSL shaders at module-level via Vite's `?raw` suffix (which breaks in Deno),
the `WebGpuRawConeEngine` constructor accepts a `WebGpuRawConeEngineShaders` object containing all
six shader sources as strings. The Deno runner loads them via `readFileSync`.

### Buffer Usage Constants

The engine uses raw WebGPU `GPUBufferUsage` flag values directly (not Babylon.js constants):

| Flag | Value |
|------|-------|
| `MAP_READ` | `0x1` |
| `MAP_WRITE` | `0x2` |
| `COPY_SRC` | `0x4` |
| `COPY_DST` | `0x8` |
| `STORAGE` | `0x80` |
| `VERTEX` | `0x20` |

Note: `MAP_READ` and `MAP_WRITE` are **mutually exclusive** — a buffer must have one or the other,
not both. Using both causes undefined behavior and GPU panics in some drivers.

### Static Town Precompute

The engine implements `computeStaticTown()` inline (rather than calling the shared
`computeStaticTownPrecomputeWithWebGpu()` from `static-town-runtime.ts`, which uses Vite `?raw`
imports). This keeps the Deno path fully self-contained.

### Zero-Length Buffer Guard

`RawStorageBuffer.update()` skips `writeBuffer` calls for empty data, because some
Deno/Vulkan drivers panic on zero-length `queue.writeBuffer` submissions.

## Report Output

The runner writes to `benchmark/reports/`:

- `phase2-synthetic-cone-deno.latest.json` — structured benchmark data
- `phase2-synthetic-cone-deno.latest.md` — markdown summary
- `phase2-synthetic-cone-deno.latest.html` — formatted HTML report

## Comparison with Chromium (Playwright) Benchmark

The Deno runner is functionally equivalent to the Chromium-based benchmark
(`phase2-synthetic-cone-benchmark.ts`), but runs without a browser. The main differences:

- **Profile**: only `webgpu` (no `webgl2`)
- **GPU timing**: not available (no `EXT_disjoint_timer_query` in Deno; GPU timestamp queries are not implemented)
- **Memory**: always reports 0 (Deno doesn't expose JS heap stats)
- **Descriptor builds**: always reports `-1` (not applicable to the raw-WebGPU path)
