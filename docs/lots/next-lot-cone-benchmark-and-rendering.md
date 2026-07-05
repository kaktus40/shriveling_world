# Next Lot: Cone Benchmark And Rendering Follow-Up

## Context

The cone pipeline now has CPU, WebGL2, WebGPU, and combined paths covered by dedicated benchmarks. Cones are visible by default in the app. Intersection debug metadata is no longer produced in production paths and remains available for benchmark/debug validation through explicit options.

The latest benchmark suite includes:

- `app-profile-benchmark`: UI-level replay timings.
- `cone-benchmark`: cone pipeline timings across CPU/WebGL2/WebGPU profiles on five years.
- `cone-intersection-benchmark`: CPU intersection algorithm comparison on five years.

Current limitation: `app-profile-benchmark` still reports UI replay timings primarily through country replay counters. It must explicitly measure and assert both country and cone pipelines in the e2e/browser path.

## Corrections To Implement

### 1. Split App E2E Pipeline Measurements

Add explicit app-level measurements for both pipelines:

- Country pipeline.
- Cone pipeline.

The report should expose two separate synthesis matrices:

- `Country Pipeline Matrix`: rows are country steps/substeps, columns are profiles.
- `Cone Pipeline Matrix`: rows are cone steps/substeps, columns are profiles.

Each matrix cell contains the measured duration in milliseconds. The minimum duration per row must be highlighted.

The reduced e2e coverage should gate the same split:

- country replay on the reduced dataset;
- cone replay on the reduced dataset;
- profile switch behavior where the active compute backend changes.

### 2. Add Cone Runtime Counters To Viewport

Expose cone-specific diagnostics on `AppBabylonViewport.svelte`, alongside the existing country diagnostics:

- `data-cone-replay-count`
- `data-cone-descriptor-count`
- `data-cone-buffer-signature` or equivalent stable signature
- visible text such as `Cones layer: yes/no` or `Cones rendered: N`

These counters must increment when the cone layer is rebuilt due to:

- year change;
- projection change;
- cone settings change;
- profile switch when the cone GPU engine changes.

The country counter must remain isolated from the cone counter.

### 3. Add E2E Assertions For Cone Pipeline

Add an e2e test that proves the cone pipeline runs in the app, not only in isolated benchmarks:

- Load `demo-reduced` or the benchmark dataset depending on runtime cost.
- Assert cones are visible by default.
- Assert `data-cone-descriptor-count > 0`.
- Change year and assert `data-cone-replay-count` increases.
- Change projection and assert cone signature or replay count changes.
- Run at least WebGL2; WebGPU should be covered when available.

### 4. Update App Profile Benchmark Report Shape

The app profile report should model measured steps with a `pipeline` dimension:

- `pipeline: 'country' | 'cone' | 'app'`
- `name: string`
- `durationMs: number`

The Markdown/HTML report should render:

- inputs table;
- country matrix;
- cone matrix;
- optional app/bootstrap matrix for dataset load and scene/profile setup;
- detailed raw timing table.

### 5. Keep Dedicated Cone Benchmarks

Do not remove the existing dedicated benchmarks:

- `cone-benchmark` remains the stage-level compute benchmark.
- `cone-intersection-benchmark` remains the algorithm comparison benchmark.
- `app-profile-benchmark` remains the app-level replay benchmark and must keep the split country/cone matrices.

The app-level benchmark should answer: “does the UI trigger both pipelines and how expensive are they end-to-end?”

The cone benchmark should answer: “which compute profile/stage is fastest when isolated?”

## Improvement Tracks Retained

### A. Reduce GPU Readbacks

The biggest technical improvement remains reducing CPU readbacks, especially in WebGPU. Production should keep raw/ciseled/final buffers GPU-resident as long as possible.

Expected impact:

- lower WebGPU variance;
- lower staged pipeline cost;
- more representative GPU compute timings.

### B. Direct GPU Buffer Rendering

The current cone app path still converts GPU/CPU output into Babylon mesh descriptors. A future path should bind GPU buffers directly as vertex buffers where feasible.

Expected impact:

- less CPU allocation;
- less JS array conversion;
- clearer separation between compute and rendering costs.

### C. Intersection Algorithm Reassessment

The dedicated intersection benchmark shows the current CPU oracle is faster than the alternative CPU strategies on `World_1M` with 498 cities, 72 samples, and neighbor limit 64. The alternatives are correct but not profitable in this workload.

Retained action:

- keep the oracle as baseline;
- avoid routing production through slower alternatives;
- revisit alternatives only with stronger spatial pruning or different datasets.

### D. Benchmark Stability

Some WebGPU runs show large readback stalls. The benchmark should distinguish:

- dispatch/compute time;
- readback time;
- CPU descriptor/mesh conversion time;
- UI/Babylon replay time.

Future work can add GPU timestamp queries if supported by the selected runtime.

## Acceptance Criteria

- `npm run validate` passes.
- `npm run test:units` passes.
- `npm run benchmark:e2e` passes.
- App e2e proves both country and cone pipelines run.
- App benchmark report contains two matrices: country and cone.
- Cone counters are visible in DOM attributes and are independent from country counters.
- Reports continue to include input context: dataset, city count, edge count, year count, tested years, angular precision, samples, and profile.
