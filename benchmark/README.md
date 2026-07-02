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
| dataset-load | 326 ms | 2171 ms | 4944 ms |
| country-finalization | **8 ms** | — | — |
| year-replay | — | 151 ms | 172 ms |
| projection-replay | — | **544 ms** | **475 ms** |

**Key findings:**

- **Projection replay** improved from ~3.5 s (SwiftShader) to ~0.5 s (Vulkan),
  confirming the previous gulf was a software-rendering artifact, not a
  framework issue.
- **WebGPU projection-replay** (475 ms) is 13 % faster than WebGL2 (544 ms),
  consistent with the zero-copy StorageBuffer → VertexBuffer path.
- **CPU finalization** is 8 ms — the oracle baseline runs 60–70× faster than
  the GPU replay paths.
- **WebGPU dataset-load** (4.9 s) is the new bottleneck, dominated by device
  initialisation and shader compilation.
