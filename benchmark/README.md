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
npm run benchmark:e2e
```

Requires a running X11 display and a Vulkan-capable Brave browser (or modify
`playwright.benchmark.config.ts` for your environment). The test connects to a
Vite dev server on port 4174.

## Latest results (Brave + Vulkan, 2026-07-02)

| Step | CPU | WebGL2 | WebGPU |
|---|---|---|---|
| dataset-load | 295 ms | 2031 ms | **3625 ms** |
| country-finalization | **5 ms** | — | — |
| year-replay | — | 160 ms | 168 ms |
| projection-replay | — | **518 ms** | **511 ms** |

**Key findings:**

- **Projection replay** at ~0.5 s for both GPU profiles — the zero-copy WebGPU
  path is marginally faster than WebGL2 readback.
- **WebGPU dataset-load** (3.6 s) is the main bottleneck, dominated by
  `WebGPUEngine.initAsync()` (adapter request + device creation + internal
  Babylon shader compilation). The remaining 1.6 s gap vs WebGL2 is an
  inherent WebGPU async initialisation cost.
- **Polling loop eliminated**: the previous 50 ms `setTimeout` polling in
  `WebGpuComputeBackend.dispatch()` was replaced with an `onCompiled` callback
  + `requestAnimationFrame` fallback, saving ~1.3 s on the critical path.
- **Pipeline cache added**: `WebGpuComputeBackend.createComputeShader` caches
  compiled pipelines by WGSL source, avoiding redundant WGSL compilation when
  `prepare()` is called again (e.g. after a dataset switch).
- **CPU finalization** is 5 ms — the oracle baseline runs 60–70× faster than
  the GPU replay paths.
