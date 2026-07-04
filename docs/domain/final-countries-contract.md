# Final Countries Contract

This document describes the target contract for the final country-rendering
kernel, named `final-countries`.

The goal is to mirror the structure already used by `final-cones` and
`final-curves`:

- one final display-oriented kernel;
- one stable render-ready output contract;
- one replay entry point when the projection mix or country display changes.

## Intent

`final-countries` is the final country emission kernel.

It should:

- consume the prepared country geometry produced by stage 2;
- consume the boundary / clipping decision;
- consume the selected projection start/end pair and their respective projection settings;
- consume the country extrusion depth;
- emit render-ready country vertex positions already projected in Babylon
  display space.
- Only the projection parameters required by the selected projection mode
  should be surfaced in the IHM; the rest remain part of the internal
  projection contract.

The final country stage does not own the stable topology contract:

- triangle indices are already frozen after stage 2 and are injected once in
  Babylon when the country mesh list is created;
- geographic UV coordinates are already frozen after stage 2 and are injected
  once alongside the indices;
- the final pass only updates the projected vertex positions and the
  extrusion-dependent coordinates.

The final contract is now canonical. The country projection logic belongs to
`final-countries` and must not be exposed as a separate runtime milestone.
The shared implementation lives in
[`src/lib/compute/shared/final-country-geometry.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/shared/final-country-geometry.ts)
and is dispatched by the profile-specific native GPU kernels:

- [`src/lib/compute/webgl2/passes/final-countries/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgl2/passes/final-countries/index.ts)
- [`src/lib/compute/webgpu/passes/final-countries/index.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/webgpu/passes/final-countries/index.ts)
- The shader sources live under [`src/lib/compute/kernels/final-countries/`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/compute/kernels/final-countries) and use the same projection formulas as the historical migration shaders.

## Position In The Runtime

The target order is:

1. `geojson-boundary-precompute`
2. `geojson-boundary-raycast`
3. `final-countries`
4. Babylon mesh update

`final-countries` is the stage that should remain visible to the runtime
matrix and to the replay rules. Its output is already ready for mesh
injection.

## Input Model

The final country stage should receive:

- prepared country geometry with stable indices and UVs already fixed;
- boundary enable / disable flag;
- projection start / end / mix;
- projection start settings;
- projection end settings;
- extrusion depth;

The stage must not rebuild the country topology. It should only finalize the
vertex positions for display.

## Output Model

The output should be a dense render-ready country buffer, comparable in spirit
to:

- `finalConeGeometryEcef` for cones;
- `curveVertexPositions` for curves.

The exact buffer naming can remain a code-level decision, but the contract
should remain final-stage oriented and render-ready. Babylon should receive the
vertices directly and must not reapply the projection mix.

## Babylon Consumption

Babylon should receive the country output through a dedicated adapter:

- create or rebind the stable mesh shell as early as phase 2 when the topology
  is known;
- dispose obsolete meshes when the dataset changes;
- update vertex payloads when year or projection changes only affect the final
  geometry.
- The country meshes reuse the historical world-map texture contract:
  geographic UVs are preserved and the shared earth map texture is used for
  display.

The Babylon globe shell itself keeps its own UV adapter contract. Its sphere
mapping is an application concern and must not be conflated with the final
country projection contract.

The renderer remains a consumer. It must not own the country projection logic.

## Replay Rules

`final-countries` must replay when:

- the dataset changes;
- the projection mix changes;
- the projection parameters change;
- the country extrusion depth changes;
- the active compute profile changes;
- the country boundary restriction contract changes.

`final-countries` must not replay when:

- only the country opacity changes;
- only the Babylon window state changes;
- only the dataset summary or panel layout changes;
- only the stable country indices or UVs are being rebound to already created
  meshes.

## Related Documents

- [Dataset change to render runtime](../runtime/dataset-change-to-render-runtime.md)
- [Browser GPU runtime notes](../runtime/browser-gpu-runtime-notes.md)
- [Browser GPU runtime stage matrix](../runtime/browser-gpu-runtime-stage-matrix.md)
- [Dataflow dataset to render](../runtime/dataflow-dataset-to-render.md)
- [Rendering diagrams](../diagrams/rendering/README.md)
