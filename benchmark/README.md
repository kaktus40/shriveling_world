# Playwright Benchmarks

This folder stores Playwright benchmark tests and generated analysis reports.

The interactive analysis page lives at `/benchmark` in the app and lets you
pick one or more datasets before running the benchmark and inspecting the
charts. It keeps a local history in the browser and can import JSON reports
from Playwright or from a previous `/benchmark` export.

Generated files:

- `benchmark/reports/app-profile-benchmark.latest.json`
- `benchmark/reports/app-profile-benchmark.latest.md`
- `benchmark/reports/app-profile-benchmark.latest.html`

The benchmark suite measures the larger `World_1M` dataset flow in `app`
across the three compute profiles (CPU oracle, WebGL2, WebGPU) and records:

- dataset load time;
- country finalization time (CPU only);
- year replay time;
- projection replay time;
- country replay count sanity checks.

The HTML report is the recommended entry point for analysis because it groups
the results by profile, compares step timings, and can be opened directly from
the `benchmark/reports` folder.

## Running

```sh
# All browsers
npm run benchmark:e2e

# Specific browser
npx playwright test --config playwright.benchmark.config.ts --project=brave-benchmark
npx playwright test --config playwright.benchmark.config.ts --project=chrome-benchmark
npx playwright test --config playwright.benchmark.config.ts --project=firefox-benchmark
```

Requires a running X11 display and a Vulkan-capable browser. Supported projects:
- `brave-benchmark` — Brave with `--enable-unsafe-webgpu` (default)
- `chrome-benchmark` — Google Chrome with `--enable-unsafe-webgpu`
- `firefox-benchmark` — Firefox with `dom.webgpu.enabled=true`

The test connects to a Vite dev server on port 4174.

## Latest results (Brave + Vulkan, World_1M)

| Step | CPU | WebGL2 | WebGPU |
|---|---|---|---|
| dataset-load | 337 ms | 2258 ms | **4140 ms** |
| country-finalization | **7 ms** | — | — |
| year-replay | — | 166 ms | 163 ms |
| projection-replay | — | **517 ms** | **468 ms** |

**Key findings:**

- **Projection replay** at ~0.5 s for both GPU profiles — the zero-copy WebGPU
  path is marginally faster than WebGL2 readback.
- **WebGPU dataset-load** (3.7 s) is the main bottleneck, dominated by
  `WebGPUEngine.initAsync()` (adapter request + device creation + internal
  Babylon shader compilation). The remaining ~1.5 s gap vs WebGL2 is an
  inherent WebGPU async initialisation cost that cannot be eliminated with
  the current canvas lifecycle (`{#key activeProfile}` destroys the canvas
  on profile switch, invalidating any pre-warmed engine on the real canvas).
- **Polling loop eliminated**: the previous 50 ms `setTimeout` polling in
  `WebGpuComputeBackend.dispatch()` was replaced with an `onCompiled` callback
  + `requestAnimationFrame` fallback, saving **~1.3 s** on the critical path
  (WebGPU dataset-load went from 4944 ms to 3625 ms, a **27 % improvement**).
- **Pipeline cache added**: `WebGpuComputeBackend.createComputeShader` caches
  compiled pipelines by WGSL source, avoiding redundant WGSL compilation when
  `prepare()` is called again (e.g. after a dataset switch).
- **Engine registry pending map**: `BabylonEngineRegistry.obtain()` tracks
  in-flight creation promises to avoid launching two `initAsync()` calls
  simultaneously for the same profile.
- **CPU finalization** is 7 ms — the oracle baseline runs 60–70× faster than
  the GPU replay paths.

### Historical evolution

| Date | WebGPU dataset-load | WebGL2 dataset-load | Change |
|---|---|---|---|
| Before Lot 0 | 4944 ms | 4277 ms | Baseline (SwiftShader) |
| After callback + cache | 3625 ms | 2031 ms | -27 % WebGPU |
| After pending map | 3742 ms | 2242 ms | Stable |
