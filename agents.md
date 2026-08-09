# Agents Work Summary - Shriveling World App Fluidity Rebuild

This document records the engineering tasks, investigations, and improvements performed during this session.

## 1. GPU Timing Instrumentation (Lot AA — A1/A2)
- **WebGL2 real GPU timers (A2, delivered)**: `EXT_disjoint_timer_query` (WebGL1) is unavailable on this machine, but **`EXT_disjoint_timer_query_webgl2` is available** → `measureGpuTime` in `tests/e2e/benchmarks/helpers/phase2-synthetic-cone-benchmark.ts` is now dual-API (WebGL2 core `gl.createQuery`/`beginQuery(gl2.TIME_ELAPSED_EXT)`/`getQueryParameter(q, gl.QUERY_RESULT)`; WebGL1 `createQueryEXT`/`getQueryObjectEXT` fallback). Real values in reports: webgl2 GPU fused ≈ 44–74 ms, GPU fin ≈ 195–278 ms. Probe (`probe-gpu-timer-benchmark.spec.ts`) extended to report `timerExt2` + `hasTimerExtensions`.
- **WebGPU timestamp-query (A1, partial)**:
  - `WebGpuRawConeEngine` (`dispatchFusedCones`/`dispatchFinalCones`): `timestampWrites` pass descriptors + `resolveQuerySet` → `QUERY_RESOLVE` buffer → `copyBufferToBuffer` → `MAP_READ`, ms via `timestampPeriod`, feature-gated (`device.features.has('timestamp-query')`), exposed as `gpuTimingsMs` on outputs.
  - `WebGpuConeGpuEngine` (Babylon): `resetGpuTiming`/`sumGpuTimingMs` via `gpuTimeInFrame.counter`, `gpuTimingsMs` plumbed on fused/final outputs; harness gates `enableGPUTimingMeasurements` behind `DEBUG_PHASE2_WEBGPU_TIMING=1`.
  - **Empirical finding (2026-08-09)**: timestamps write **zero ticks everywhere on this machine** — Deno 2.9.5/wgpu-core Vulkan (RTX 5060 + Intel iGPU) and Chromium 151/Dawn (probe raw: `requestDevice({requiredFeatures:['timestamp-query']})` OK, adapter nvidia/blackwell, ticks `[0,0]`; SwiftShader GL/Vulkan idem). Feature exposed (`--enable-unsafe-webgpu` + `WebGPUDeveloperFeatures`) but never written → webgpu GPU columns read `-1`. Deno bench now requests the feature (`requestDevice({requiredFeatures:['timestamp-query']})`).
- **`static-town-runtime.ts`**: documented browser-only `?raw` WGSL/GLSL imports so Deno contexts use inline engine alternatives.

## 2. WebGPU vs WebGL2 Fused-Cones Gap — Verdict (2026-08-09)
- Problem: webgpu fused ≈ 3 s vs webgl2 ≈ 80 ms at 5000 cities in the perf bench (readback mode).
- Measured native vs readback with **GPU-synced** native dispatch (`waitForGpuQueue` webgpu / `gl.finish` webgl2):
  - 5000 cities / 1.8M rays: **webgpu fused native = 3 ms, webgl2 = 4 ms** → compute is equal, webgpu slightly faster.
  - Readback: webgpu **4 412 ms** vs webgl2 **92 ms** — strictly **linear ~155 ns/byte** (55 ms @ 288 KB, 138 ms @ 864 KB, 4 412 ms @ 28.8 MB), ~48× slower than `readPixels`.
- **Conclusion**: the gap is entirely the WebGPU readback path (`copyBufferToBuffer` + `mapAsync`, Babylon `webgpuEngine.pure.js:3222`), **not the compute** — it disappears in production (`mode: 'native'`, no readback). Readback is a bench-only artifact (validation/parity). Documented in `docs/lots/lot-aa-gpu-timing-and-webgpu-backend-perf.md` and the report note (`tests/helpers/phase2-synthetic-cone.ts`).
- **B3 (bind group cache) rejected with rationale**: Babylon already caches bind groups per ComputeShader (`WebGPUComputeContext._bindGroups` rebuilt only when `_bindGroups.length === 0`, `webgpuComputeContext.js:8`; `setStorageBuffer` marks dirty only when the bound object identity changes, `computeShader.pure.js:194`). Our backend binds stable, pre-allocated buffer instances (created once at prepare, updated in place; fused `outputFusedConesStorage` shared across years, `webgpu-cone.ts:490`) → **0 `createBindGroup` per frame (final-cones per render) and 0 per year change in production**. Only `mode: 'readback'` allocates a fresh StorageBuffer per dispatch → microseconds, negligible vs the 4.4s readback. No measurable production gain; nothing to implement. Corrected the inaccurate lot-aa note ("bind group recréé à chaque setStorageBuffer").

## 3. TypeScript & Quality Assurance
- **Type Checking (`svelte-check`)**: 0 errors, 0 warnings.
- **Unit Testing**: `npm run test:units` — 102 tests passed across 29 test files.

## 4. Session State (2026-08-09)
- `npm run validate`: 0 errors, 0 warnings.
- `npm run test:units`: 102 passed / 29 files.
- Committed: `99cd44b5` `feat(benchmark): real WebGL2 GPU timers + WebGPU timestamp-query instrumentation` (12 files, A1/A2 + verdict docs); `f8446ffd` `docs: update agents session summary with GPU timing work and verdict`. Working tree clean except pending B3-rejection doc commit.
- Branch: `app-fluidity-rebuild`.

## 5. Remaining Tasks

### Lot AA (docs/lots/lot-aa-gpu-timing-and-webgpu-backend-perf.md)
- [x] **A2** — WebGL2 real GPU timers via `EXT_disjoint_timer_query_webgl2` (delivered, real values in reports).
- [ ] **A1 (partial)** — instrumentation implemented (Deno engine + Babylon engine + harness gate) but timestamps write zero on this machine (Dawn AND wgpu). Still to do:
  - re-test on a machine where timestamp queries work (`DEBUG_PHASE2_WEBGPU_TIMING=1`), then check A1;
  - or check a wgpu-core/Deno upgrade if a fix is available.
- [x] **B3** — rejected with rationale (bind groups already cached natively by Babylon; stable instances in production → no gain).
- [ ] Purge legacy raw-cones/intersections paths (`ConeGpuEngine` interface, `setupRawConesCache`, `dispatchRawCones`, `dispatchConeIntersections`) if unused after B4.
- [ ] Final validation: `validate-shaders`, build, unit, parity re-run (fused output CPU/WebGL2/WebGPU bit-à-bit) + performance on DISPLAY=:0.
- [ ] B4/B2 checklist items already implemented in code (fused `vec4` cache + binary-search alpha; textures limited to 4).

### Project plan (docs/project/app-fluidity-rebuild-plan.md)
- [ ] Remaining doc gap (`docs/reports/todo-conformity-cartography.md:97`): e2e coverage of shader compile/readback errors on WebGL2 and WebGPU.

### Known blocker (out of lot scope)
- e2e app under xvfb → pre-existing V8 OOM (~4.5 GB/renderer on World_1M); unit + benchmarks OK.
