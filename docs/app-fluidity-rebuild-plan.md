# App Fluidity Rebuild Plan

This branch is a clean restart for the operational `app` surface.

The migration branch at `/home/abdou/workspace/shriveling_world_migration` remains
the reference implementation for:

- kernel contracts;
- replay rules;
- stage matrix;
- Babylon adapter expectations;
- documented runtime behavior.

## Objective

Rebuild the application around one priority only: fluidity.

The app must feel immediate when the user changes:

- year;
- projection mix;
- projection parameters;
- compute profile;
- display toggles.

The target behavior is the historical `master` model:

- one persistent runtime per profile;
- one persistent scene context;
- one stable set of programs and buffers;
- minimal replay from the first affected stage;
- no full reload for local interaction changes.

The application scene is fed by three parallel business pipelines built from
the same dataset:

- cones;
- curves;
- countries.

These pipelines must remain independent in their internal replay boundaries
while still being coordinated for shared events, so a dataset or year change
can replay the three branches in parallel before Babylon consumes the final
outputs.

## Order Of Geometry Lots

The next business sequence to follow is fixed as:

1. cones;
2. curves.

This order is the reference for the remaining geometry lots and their e2e
checks.

## Reference Rules

The following rules are fixed by the migration documentation and must be
respected in the rebuild:

- `dynamic-town-precompute` owns the year-keyed cache;
- `raw-cones-precompute` is the first replay point for year changes;
- `final-cones-precompute` owns the four-state global restriction mode;
- `final-countries` and `final-curves-precompute` consume the same
  projection pair contract;
- Babylon receives ready-to-display geometry and must not recreate the full
  scene on each interaction;
- the CPU profile remains the oracle and the fallback for characterization,
  but it is not exposed to the end user in the application shell;
- country meshes are cleared and regenerated once at the end of stage 2 after
  dataset ingestion and preparation have stabilized;
- the country render contract is the synthetic texture composed from the earth
  map and the boundary overlay, with one Babylon mesh per country.
- the country final stage only reprojects vertex positions and extrusion depth;
  stable country triangle indices and UVs are frozen after stage 2 and are
  injected once when the Babylon country mesh list is created.

## Rebuild Phases

### Phase 1: Minimal shell

- restore only the application shell structure;
- keep a single visible landing surface for `app`;
- wire a dummy loading path and a blank scene placeholder;
- ensure no automatic dataset loading happens on route entry.

### Phase 2: Persistent runtime

- recreate the compute runtime as a long-lived object;
- warm all eligible profiles at startup;
- preserve contexts, programs, and textures;
- make year and projection updates mutate inputs only.

### Phase 3: Replay boundaries

- split dataset load from runtime replay;
- isolate the minimal replay chain for year changes;
- isolate the minimal replay chain for projection changes;
- keep the replay scheduler coalesced and deterministic.

### Phase 4: Babylon adapters

- reintroduce city, country, cone, and curve adapters one family at a time;
- keep mesh creation and mesh refresh responsibilities explicit;
- avoid decorative scene objects that do not support the business geometry.

### Phase 5: Tests and measurements

- add reduced-dataset e2e coverage first;
- validate Babylon mesh generation after dataset load;
- validate year and projection replay latency;
- compare the new behavior against the historical `master` reference.

## Working Rule

Do not rebuild convenience features before the fluidity baseline is restored.
If a feature increases orchestration cost without improving the render flow,
it stays out until the baseline is stable.

## Execution Red Thread

This is the practical order to follow while rebuilding the branch.

1. Recreate the smallest possible `app` shell.
- keep one route entry point only;
- no automatic dataset load;
- no decorative scene objects;
- visible empty-state feedback only.

2. Restore a persistent compute runtime.
- one warmed backend per eligible profile;
- long-lived contexts and programs;
- stable textures and buffers;
- no recreation on year/projection changes.

3. Reintroduce replay boundaries.
- dataset load stays a one-shot operation;
- year changes replay from the annual cache;
- projection changes replay only the final geometry stages;
- projection parameter edits remain local and do not restart the whole pipeline.

4. Rebuild Babylon adapters one family at a time.
- cities first;
- then countries;
- then cones;
- then curves;
- each adapter only consumes ready geometry.

5. Add reduced e2e coverage as soon as one visible path exists.
- explicit dataset load;
- Babylon mesh generation;
- year replay;
- projection replay;
- no hidden full reloads.

6. Compare against the historical `master` behavior.
- keep the old branch as the reference for responsiveness;
- validate that the new path preserves the same interaction feel;
- stop adding product extras until the baseline is fluid.

## Detailed Technical Lots

### Lot 1: Shell and routing

- [ ] Recreate the minimal `app` route entry.
- [ ] Keep `workspace` and other views out of the initial boot path.
- [ ] Ensure no dataset is loaded automatically on route entry.
- [ ] Add a clear empty state for the first screen.
- [ ] Keep the initial UI free of decorative scene objects.

### Lot 2: Persistent runtime

- [ ] Instantiate one compute runtime per eligible profile.
- [ ] Warm the runtime as part of app startup.
- [ ] Keep contexts, programs, textures, and buffers alive across interactions.
- [ ] Avoid runtime recreation when only year or projection changes.
- [ ] Preserve a stable backend selection contract.

### Lot 3: Replay rules

- [ ] Formalize the event contract for dataset, year, projection mix, projection parameters, profile, and display toggles.
- [ ] Make dataset load the only operation that can rebuild the full workspace snapshot.
- [ ] Make year changes start from the annual cache.
- [ ] Make projection changes replay only the final geometry chain.
- [ ] Keep projection parameter edits local to the same replay chain.
- [ ] Coalesce rapid UI changes into a single replay request.

### Lot 4: Annual caches and warm-up

- [ ] Restore the annual cache as a first-class input for replay.
- [ ] Keep annual cache entries year-keyed and radians-first inside the runtime;
      convert only at the UI boundary.
- [ ] Make the cache a source of acceleration, not a blocking dependency.
- [ ] Prewarm the annual data in the background after dataset load.
- [ ] Make cache miss handling explicit and recoverable.
- [ ] Keep the cache contract aligned with the documented stage matrix.

### Lot 5: Babylon adapters

- [ ] Reintroduce city markers as the first visible adapter.
- [ ] Reintroduce country meshes as a separate adapter family.
- [ ] Reintroduce cones as a dedicated adapter family.
- [ ] Reintroduce curves after the other geometry families are stable.
- [ ] Ensure Babylon consumes ready geometry only.
- [ ] Avoid decorative meshes that do not serve the business flow.
- [ ] Clear the Babylon country mesh list and rebuild it once at the end of
      stage 2, with one mesh per country.
- [ ] Keep the country adapter aligned with the historical two-layer extrusion
      model: fixed upper layer, lower layer extruded toward the Earth center
      up to the canonical application limit.
- [ ] Keep the country material as one synthetic texture built from the earth
      map and the country boundary overlay, with opacity driven by one slider.

### Lot 5b: Cone Path Detail

This lot must respect the stage contract documented in
[`docs/final-cones-flow.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/final-cones-flow.md).

The cone pipeline runs in parallel with the curve and country pipelines from
the same dataset, and replay scheduling must keep that fan-out explicit.

- [ ] Keep dataset ingestion as the only entry point that can rebuild the full workspace snapshot.
- [ ] Preserve the prepared dataset as the stable source for city indices, edge indices, and profile selection.
- [ ] Keep the static-town stage responsible for the persistent spatial invariants reused downstream.
- [ ] Ensure city matrices and ordered-pair invariants remain stable across yearly replay.
- [ ] Keep the yearly cache keyed by year and built from the static town invariants.
- [ ] Preserve Road alpha and yearly dynamic link state as the replay boundary for year changes.
- [ ] Keep the raw-cone stage responsible for yearly cone bases and cone parameters.
- [ ] Preserve the three cone shapes and the azimuth sampling contract across profiles.
- [ ] Keep cone intersections responsible for ciseled rims and pruning diagnostics.
- [ ] Preserve the oracle, symmetric-order, alpha-aware, and block-pruned contracts as comparable profiles.
- [ ] Keep the boundary raycast contract separate from cone intersection heuristics.
- [ ] Keep the final cone stage limited to render-ready vertex emission.
- [ ] Preserve the global restriction mode as the canonical runtime parameter for cones.
- [ ] Make Babylon consume only the final cone output.
- [ ] Keep one mesh per cone and avoid recreating the whole scene on local replay.
- [ ] Keep the cone branch replayed in parallel with the curve and country branches for shared events that affect all three pipelines.
- [ ] Add reduced-dataset e2e coverage for the cone path in `app`.
- [ ] Validate dataset load, year replay, projection replay, and restriction-mode replay with Playwright.

#### Cone Replay Rules

- [ ] Dataset change: replay from ingestion.
- [ ] Year change: replay from `raw-cones-precompute` unless the yearly cache is already warm.
- [ ] Projection change: replay `final-cones`.
- [ ] Projection-parameter change: replay `final-cones`.
- [ ] Global restriction mode change: replay `final-cones`.
- [ ] Boundary toggle change: replay `final-cones`.
- [ ] Cone intersection heuristic change: replay `cone-intersections-precompute` and downstream stages.
- [ ] Shared dataset or year changes: replay the cone, curve, and country pipelines in parallel, then hand the resulting buffers to Babylon together.

#### Cone Lot Files

- [`docs/final-cones-flow.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/final-cones-flow.md)
- [`src/lib/compute/webgl2/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-cones/index.ts)
- [`src/lib/compute/webgpu/passes/final-cones/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-cones/index.ts)
- [`src/lib/components/app/AppBabylonViewport.svelte`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/components/app/AppBabylonViewport.svelte)
- [`docs/dataflow-dataset-to-render.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataflow-dataset-to-render.md)
- [`docs/dataset-change-to-render-runtime.md`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/docs/dataset-change-to-render-runtime.md)

### Lot 6: Compute backend parity

- [ ] Restore the `GPUComputer.calculate()` mental model in the new runtime.
- [ ] Keep the CPU oracle for characterization.
- [ ] Make WebGL2 and WebGPU use the same logical replay boundaries.
- [ ] Keep shader/context initialization persistent.
- [ ] Validate that replay only refreshes uniforms and textures when possible.
- [ ] Priority 1: turn the country path into a real GPU-backed final stage
      (`final-countries`) so the Babylon country meshes are fed by the same
      replay model as the cones and curves.

### Next Session Reentry Point

The next concrete work item after the current state is:

- Lot 6: Compute backend parity
- then Lot 7: E2E and characterization

Start by checking the remaining WebGL2 / WebGPU backend parity gaps against the
CPU oracle, then resume the reduced-dataset Playwright coverage once the replay
contract is stable again.

### Immediate Follow-Up

After the current country material and extrusion work, the next practical
sequence is:

1. Verify the country rendering visually in `app`.
- confirm that opacity affects every face of the extruded country mesh;
- confirm that the extrusion remains readable with `Mesh.DOUBLESIDE`.

2. Re-stabilize interaction fluidity.
- year slider;
- projection mix;
- no UI blocking while values change.

3. Promote the country finalization path to a real GPU pass.
- make `final-countries` the runtime-owned final stage for country vertices;
- keep the Babylon adapter as a consumer of ready geometry only;
- align WebGL2 and WebGPU around the same country replay boundary.

3. Consolidate the Babylon country contract.
- keep the synthetic country texture as the single country material contract.

4. Then move to the other geometry layers.
- cones;
- curves;
- then targeted e2e tests on year / projection changes.

### Lot 7: E2E and characterization

- [ ] Add a reduced-dataset e2e scenario for `app`.
- [ ] Verify Babylon mesh generation after explicit dataset load.
- [ ] Verify year replay without full reload.
- [ ] Verify projection replay without full reload.
- [ ] Add profile-specific checks for WebGL2 and WebGPU.
- [ ] Keep CPU fixtures small enough to remain fast and deterministic.
- [ ] Run tests at the end of every technical lot before moving to the next one.
- [ ] Introduce Playwright e2e as soon as the first visible `app` shell exists.
- [ ] Use Playwright to stress year and projection changes early, not only at the end.
- [ ] Treat any loss of fluidity on year/projection changes as a blocker for the lot in progress.

### Lot 8: Documentation and acceptance

- [ ] Keep the migration branch as the source of truth for the contracts.
- [ ] Document any deviation from the historical `master` behavior.
- [ ] Update the runtime docs when a replay boundary changes.
- [ ] Document the canonical country texture synthesis and the extrusion limit
      constant so the app, workspace, and future Rust port share the same
      country contract.
- [ ] Reject feature additions that do not improve fluidity.
- [ ] Mark a lot complete only when the code and documentation match.
- [ ] Keep test evidence aligned with each lot so the documentation reflects what was actually validated.

### Lot 9: Reuse from the migration branch

- [ ] Reuse the kernel contracts already stabilized in the migration branch.
- [ ] Reuse the replay matrix and stage boundary rules already documented there.
- [ ] Reuse the Babylon adapter decisions that proved stable in the migration branch.
- [ ] Reuse the reduced e2e approach and fixture strategy from the migration branch.
- [ ] Reuse the CPU oracle behavior and the existing characterization logic.
- [ ] Reuse only the code that improves fluidity or reduces ambiguity; do not copy over orchestration patterns that made the previous branch heavier.
- [ ] Keep `/home/abdou/workspace/shriveling_world_migration` as the reference source for these reusable elements.

#### Reuse order

1. App shell and runtime glue.
- `src/lib/application/runtime.ts`
- `src/lib/application/replay.ts`
- `src/lib/application/app/compute.ts`
- `src/lib/application/app/testing.ts`
- `src/routes/app/+page.svelte`

2. Babylon adapters and scene controller.
- `src/lib/application/app/scene.ts`
- `src/lib/application/app/city-markers.ts`
- `src/lib/application/app/country-meshes.ts`
- `src/lib/application/app/cone-meshes.ts`
- `src/lib/application/app/business-layers.ts`
- `src/lib/components/app/AppViewport.svelte`
- `src/lib/components/app/AppControlPanel.svelte`
- `src/lib/components/app/AppProjectionRail.svelte`
- `src/lib/components/app/AppYearRail.svelte`
- `src/lib/components/app/AppModuleDock.svelte`
- `src/lib/components/app/AppLoadingModal.svelte`
- `src/lib/components/app/AppMeasurementViewport.svelte`

3. Compute runtime and replay scaffolding.
- `src/lib/compute/core/types.ts`
- `src/lib/compute/core/session.ts`
- `src/lib/compute/core/orchestrator.ts`
- `src/lib/compute/core/annual-cache.ts`
- `src/lib/compute/shared/compute.ts`
- `src/lib/compute/shared/projection-uniforms.ts`
- `src/lib/compute/webgl2/backend.ts`
- `src/lib/compute/webgl2/boundary.ts`
- `src/lib/compute/webgpu/backend.ts`
- `src/lib/compute/webgpu/boundary.ts`
- `src/lib/compute/webgpu/warming.ts`

4. Final-stage contracts and adapters.
- `src/lib/compute/webgl2/passes/final-cones/index.ts`
- `src/lib/compute/webgl2/passes/final-countries/index.ts`
- `src/lib/compute/webgl2/passes/curve-geometry/index.ts`
- `src/lib/compute/webgpu/passes/final-cones/index.ts`
- `src/lib/compute/webgpu/passes/final-countries/index.ts`
- `src/lib/compute/webgpu/passes/curve-geometry/index.ts`
- `src/lib/compute/kernels/shared/projection/*`
- `src/lib/compute/kernels/shared/math/*`

5. Documentation and characterization.
- `docs/browser-gpu-runtime-stage-matrix.md`
- `docs/dataset-change-to-render-runtime.md`
- `docs/dataflow-dataset-to-render.md`
- `docs/final-countries-contract.md`
- `docs/browser-gpu-runtime-notes.md`
- `tests/e2e/app.spec.ts`
- `tests/integration/event-driven-replay.test.ts`
- `tests/integration/webgl2-backend.test.ts`
- `tests/integration/webgpu-backend-caching.test.ts`

### First implementation sequence

1. Restore the route skeleton.
- `src/routes/app/+page.svelte`
- `src/lib/application/runtime.ts`
- `src/lib/application/replay.ts`

2. Restore the runtime request layer.
- `src/lib/application/app/compute.ts`
- `src/lib/application/app/testing.ts`

3. Restore the first visible shell components.
- `src/lib/components/app/AppViewport.svelte`
- `src/lib/components/app/AppLoadingModal.svelte`
- `src/lib/components/app/AppModuleDock.svelte`
- `src/lib/components/app/AppYearRail.svelte`

4. Restore the dataset and projection controls.
- `src/lib/components/app/AppControlPanel.svelte`
- `src/lib/components/app/AppProjectionRail.svelte`
- `src/lib/components/app/AppMeasurementViewport.svelte`

5. Restore the Babylon scene and its first adapters.
- `src/lib/application/app/scene.ts`
- `src/lib/application/app/city-markers.ts`
- `src/lib/application/app/country-meshes.ts`
- `src/lib/application/app/cone-meshes.ts`
- `src/lib/application/app/business-layers.ts`

6. Restore the compute contracts and runtime scaffolding.
- `src/lib/compute/core/types.ts`
- `src/lib/compute/core/session.ts`
- `src/lib/compute/core/orchestrator.ts`
- `src/lib/compute/core/annual-cache.ts`
- `src/lib/compute/shared/compute.ts`
- `src/lib/compute/shared/projection-uniforms.ts`

7. Restore the backend dispatchers.
- `src/lib/compute/webgl2/backend.ts`
- `src/lib/compute/webgl2/boundary.ts`
- `src/lib/compute/webgpu/backend.ts`
- `src/lib/compute/webgpu/boundary.ts`
- `src/lib/compute/webgpu/warming.ts`

8. Restore the final-stage passes.
- `src/lib/compute/webgl2/passes/final-cones/index.ts`
- `src/lib/compute/webgl2/passes/final-countries/index.ts`
- `src/lib/compute/webgl2/passes/curve-geometry/index.ts`
- `src/lib/compute/webgpu/passes/final-cones/index.ts`
- `src/lib/compute/webgpu/passes/final-countries/index.ts`
- `src/lib/compute/webgpu/passes/curve-geometry/index.ts`

9. Restore the docs and tests that validate the rebuilt flow.
- `docs/browser-gpu-runtime-stage-matrix.md`
- `docs/dataset-change-to-render-runtime.md`
- `docs/dataflow-dataset-to-render.md`
- `docs/final-countries-contract.md`
- `docs/browser-gpu-runtime-notes.md`
- `tests/e2e/app.spec.ts`
- `tests/integration/event-driven-replay.test.ts`
