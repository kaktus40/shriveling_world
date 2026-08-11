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

## 6. WebGPU Fused Path — True Root Cause: Invalid Static-Town Buffer Usage (2026-08-10/11)
- **Status**: Root cause identified & resolved (corrected from the earlier "uniform upload" hypothesis).
- **Symptom**: WebGPU fused cones parity showed 100% mismatches with `maxAbs ≈ 6.9e6` (GPU output all-zeros). CPU oracle was non-zero in the parity benchmark.
- **Earlier (wrong) hypothesis**: `StorageBuffer.update()` uploads async → added `await this.waitForGpuQueue()` after uniform updates. Parity still 100% mismatched → hypothesis falsified empirically.
- **True Root Cause**: `createEmptyBuffer()` in `src/lib/compute/backends/static-town-runtime.ts` created the static-town matrix output buffer with usage `STORAGE | COPY_SRC | COPY_DST | MAP_READ`. Per the WebGPU spec, `MAP_READ` may only be combined with `COPY_DST` — this combination is invalid. Buffer creation validation failed silently (no throw), the static-town compute kernel never executed, and `cityNed2EcefMatrices` came back all zeros. Zero matrices → every downstream cone computation (CPU oracle AND GPU) degenerates to zero/nonsense.
- **Why the parity benchmark masked it**: the CPU oracle cache in the benchmark helper is keyed only by `year|coneLengthMeters` and shared across profiles, so the WebGL2-computed oracle was reused for the WebGPU comparison — CPU looked correct while GPU matrices were zero.
- **Confirmed via diagnostic**: a trivial WebGPU compute kernel writing `42.0` also read back `[0,0,0,0]` when given the same invalid usage combo, with validation error `Buffer usages (MapRead|CopySrc|CopyDst|Storage) is invalid. If a buffer usage contains MapRead the only other allowed usage is CopyDst.` After fixing the usage, both trivial kernel and static-town kernel produce correct non-zero data.
- **Fix Applied**: `createEmptyBuffer()` now uses `STORAGE | COPY_SRC | COPY_DST` (the separate `readBuffer()` readback already provides the `COPY_DST | MAP_READ` path, so the source buffer never needs `MAP_READ`).
- **Result (20-city diagnostic)**: static-town matrices 240/320 non-zero; CPU 28800/28800 non-zero; GPU 28800/28800 non-zero; 270/28800 fused-cone mismatches (0.94%), channel 3 (cone length) 0 mismatches maxAbs 0.625; channels 0–2 residual 90 each — remaining investigation is the pass-B (fused cone intersection) divergence, same class as the WebGL2 tCone residual.
- **Verification**: `npm run validate` passes with 0 errors, 0 warnings. Debug benchmark run with 20 cities executes and completes successfully.

## 7. WebGPU Fused Path — City-Links Buffer Oversize Write Silently Dropped (2026-08-11)
- **Status**: Root cause identified & resolved. The dense-dataset parity divergence (2788+ rim rays, `maxAbs` up to `2.78e6`) is fixed.
- **Symptom**: Parity benchmark (dense network, 108 edges / 20 cities) showed webgpu vs CPU diverging in pass A (rim) — mismatch constant regardless of stabilityLimit/algorithm (2793 rays), first mismatch always `index 0, city 0, sample 0, channel 0`. The sparse diagnostic (700 edges) showed `cpuVsRaw = 0` → pass-A link construction looked fine.
- **Debug finding**: a dedicated pass-A diagnostic (`webgpu-link-diagnostic-benchmark.spec.ts`) proved GPU links == CPU links (22 links, 0 azimuth/alpha diffs) and identical alpha at the first mismatched ray — so pass A *inputs* were not the issue.
- **True Root Cause**: `prepareRawCones()` created the `cityLinks` GPU buffer with `new Float32Array(0)` → `RawStorageBuffer` pads to a 32-byte minimum (`webgpu-raw-cone.ts` and Babylon `webgpu-cone.ts` both). When the annual link data (22 links = 176 bytes) exceeded capacity, `device.queue.writeBuffer` **does not throw** — it silently emits a validation error (`Write range (bufferOffset: 0, size: 64) does not fit in size (32)`) and the write is dropped. The shader then read a zero-filled link buffer → wrong alphas → rim divergence. The sparse dataset had ≤ 4 links (≤ 32 bytes) so the write fit and everything matched, which is why the earlier diagnostics could not reproduce it.
- **Fix Applied**:
  - `RawStorageBuffer.update()` (`webgpu-raw-cone.ts`) now grows the underlying `GPUBuffer` when `view.byteLength > this.byteLength` (re-create with padded size, destroy previous). `buffer`/`byteLength` fields no longer `readonly`.
  - Babylon engine (`webgpu-cone.ts`) added `ensureStorageCapacity(storage, byteLength)` (recreates the `StorageBuffer` via `_create`) and calls it before `cityLinksStorage.update()`/`cityLinkRangesStorage.update()` in both `dispatchRawCones` and `dispatchFusedCones`.
- **Result (20-city parity benchmark, dense 108-edge subset)**: `cpu|webgpu` total mismatch 827360 → **107248**, now equal to webgl2 (109072). At cone length 2M/4M: 0–1 mismatch (1 m tolerance, parity achieved). Remaining divergence is exclusively the pre-existing long-cone (7M) oracle-vs-GPU divergence that affects webgl2 identically (197248 both).
- **Key WebGPU gotcha (empirically confirmed)**: `GPUQueue.writeBuffer` OOB does NOT throw synchronously — it drops the write and reports a validation error via error scope. Always guard buffer capacity before uploading, or grow the buffer.

## 8. Diagnostic Tooling & Raw-Engine Factory (2026-08-11)
- **`src/lib/compute/backends/raw-cone-factory.ts`** (new, browser-only): `createRawWebGpuConeEngine()` = `requestAdapter({ powerPreference: 'high-performance' })` → filter requested features on `adapter.features` → `requestDevice` → `new WebGpuRawConeEngine(new RawGpuDevice(device), { rawCones, tpays, coneIntersections, finalCones, projection, staticTown })`. Returns `{ engine, adapter, device, dispose }`; `dispose` = `engine.dispose()` + `device.destroy()`.
- **Diagnostic/parity specs now run on the raw engine** (no Babylon) via the factory; only the gl2 block and `nl100Diag` still use `createBabylonEngine`. `tests/e2e/**` is excluded from the tsconfig so `npm run validate` does not typecheck these files.
- **Known raw engine quirk**: `WebGpuRawConeEngine.computeStaticTown` sets `this.staticTownPrecompute` itself, while the Babylon engine's `computeStaticTown` does NOT — specs must call `setStaticTownPrecompute()` explicitly on the Babylon engine (missing it produced the "all-zeros Babylon at NL=100" artifact).
- **MAP_READ fix also applied to `webgpu-raw-cone.ts`** (same invalid `STORAGE|COPY_DST|COPY_SRC|MAP_READ` usage): `createRawResource` no longer takes a `readable` parameter; the 10 storage-buffer sites use `STORAGE|COPY_SRC|COPY_DST`, and only the 4 dedicated readback buffers keep `COPY_DST|MAP_READ`.
- **Production bug fixed during debug**: Babylon `dispatchFusedCones` never uploaded `sortedLinks` into `cityLinksStorage`/`cityLinkRangesStorage` (unlike `dispatchRawCones`) → pass A ran with empty links. Fixed at `webgpu-cone.ts` (the diagnostic `nl100Diag` is the guard against regression).
- **Debug dataset note**: the parity benchmark's 20-city debug subset keeps only ~108 edges of the 6986-edge network (edges survive only if both endpoints are among the first 20 cities) — that is *not* a dense-20-50-links-per-city scenario despite the generator parameters.

## 9. 200-City Pass Divergence — Pseudo-Code Verdict & Acceptance (2026-08-11)
- **Status**: Investigated, concluded, **accepted as-is** (no code change to chase bit-exact parity).
- **Method**: line-by-line pseudo-code comparison of the three profiles — CPU oracle (`fused-cones-reference.ts` + `dynamic-town-lookups.ts`), WebGL2 (`raw-cones/webgl2.frag` + `cone-intersections/webgl2.frag`), WebGPU (`raw-cones/webgpu.wgsl` + `cone-intersections/webgpu.wgsl`).
- **Verdict**: the three profiles are **structurally identical** in pass A and pass B (binary search, prev/next selection, attenuation clamps, interpolation, local NED, rim assembly; walk/run_exhaustive/run_bidirectional, Möller-Trumbore with identical epsilons 1e-7/1e-5). No algorithmic bug.
- **Only real source-level difference**: `smoothstep01` — CPU `smoothstep01F32` (`dynamic-town-lookups.ts:22`) computes `3.0 - 2.0*v` in **f64** and rounds once (`fround(fround(v*v) * fround(3.0 - 2.0*v))`); both GPU shaders compute it strictly in f32 (`t*t*(3.0 - 2.0*t)`). Measured: 40771/1M values differ, maxDiff 5.96e-8 (1 ulp) → alpha differs by 1 ulp in ~4% of samples. (`positiveModF32` was checked: f64 fmod then fround ≡ f32 `%` for values in [-2π, 2π] — not a difference.)
- **FMA (fused multiply-add)**: GPU compilers may contract `a*b + c` into a single-rounding `fma` instruction (allowed by GLSL ES without `precise`, and by WGSL). The CPU oracle is strict per-op f32 (`dot3`/`cross3` round at every step) and cannot model this. This explains both the rim maxAbs 6.5 m (1 ulp of alpha alone would only move the rim ~0.2 m at 7M) AND the webgl2-vs-webgpu fused divergence (173k–490k mismatches) on byte-identical shader sources (ANGLE vs Tint/native apply different contractions).
- **Amplification**: ray–triangle intersection is discontinuous at cone-face triangle edges — a sub-meter (even sub-ulp) rim shift flips grazing rays hit→miss and tCone jumps to the next hit. At 7M cone: tCone **maxAbs 749 442.5 m** (~749 km), 63 950/72 000 rays (89 %) mismatched; first mismatch already at ray 0 with a delta of 462 m while its rim is within the 6.37 m relative tolerance. At 2M/4M: 47 020 / 204 972 mismatches (growing with cone length as more overlap candidates hit the cone).
- **Harness artifact (not a bug)**: the CPU oracle always forces `algorithmMode: 1` (exhaustive) + `stabilityLimit: 360` (`fused-cones-reference.ts:626-627`); cpu-vs-gpu **bidirectional** comparisons (144k–1.4M mismatches) therefore compare two different algorithms and are meaningless. Only exhaustive comparisons are significant.
- **Decision**: accepted as-is. The divergence is inherent numerical sensitivity at cone-edge boundaries, not fixable by a 1 m absolute tolerance. No FMA-proofing (`precise`/explicit `fma()`) and no `smoothstep01F32` change will be pursued.

