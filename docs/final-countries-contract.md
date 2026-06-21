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

- consume the prepared country geometry;
- consume the boundary / clipping decision;
- consume the selected projection mix and projection settings;
- emit render-ready country vertices already projected in Babylon display
  space.

The final contract is now canonical. The `country-projection` preparation step
may still exist internally, but it must not own the final render contract.

## Position In The Runtime

The target order is:

1. `geojson-boundary-precompute`
2. `geojson-boundary-raycast`
3. optional `country-projection-precompute` as internal preparation
4. `final-countries-precompute`
5. Babylon mesh update

`final-countries-precompute` is the stage that should remain visible to the
runtime matrix and to the replay rules. Its output is already ready for mesh
injection.

## Input Model

The final country stage should receive:

- prepared country geometry;
- country contour buffers;
- boundary enable / disable flag;
- projection start / end / mix;
- projection settings;
- year-specific state only if the country display slice depends on it.

The stage must not rebuild the country topology. It should only finalize the
geometry for display.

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

The renderer remains a consumer. It must not own the country projection logic.

## Related Documents

- [Dataset change to render runtime](dataset-change-to-render-runtime.md)
- [Browser GPU runtime notes](browser-gpu-runtime-notes.md)
- [Browser GPU runtime stage matrix](browser-gpu-runtime-stage-matrix.md)
- [Dataflow dataset to render](dataflow-dataset-to-render.md)
- [Rendering diagrams](diagrams/rendering/README.md)
