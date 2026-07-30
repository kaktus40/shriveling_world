# Browser GPU Runtime Notes

## TL;DR
- Canonical runtime index: [`docs/runtime/README.md`](README.md)
- This is a notes appendix for browser GPU behavior.
- Keep it short and implementation-oriented.

This document captures the runtime expectations for the browser GPU backends
used by the application and workspace surfaces.

## Goal

Keep the GPU runtime persistent across successive interactive recomputations.
The historical reference is the main-branch `GPUComputer.calculate()` flow:
one canvas/context is created once, then reused for every subsequent pass.

The compute contract must also remain consistent with that historical flow:
the fragment/compute stage traverses a two-dimensional table of outputs
instead of rebuilding the backend for every year or projection change.

## Requirements

- keep the WebGL2 context alive across successive year and projection changes;
- keep the WebGPU device/context alive across successive year and projection changes;
- keep the same backend instance warm when the user only changes display
  parameters;
- recreate the backend only when the profile changes or the page is disposed;
- keep bundled test datasets available for E2E coverage of the three profiles.
- keep the page-owned compute session alive while the route remains mounted;
- prewarm the available browser GPU backends on route mount so their contexts
  and programs are operational before the first interactive recomputation;
- reuse that session across year and projection changes even when the user
  changes the display projection mix.
- treat `dynamic-town-precompute` as a yearly cache/prewarm stage for the
  dynamic alphas so that a year change can resume from `raw-cones-precompute`
  without rebuilding the earlier runtime state;
- keep the country-boundary decision at final emission time so toggling the
  boundary limit does not force a return to the GeoJSON raycast stage;
- keep the country finalization path at `final-countries` so the country layer
  can be replayed independently from cones and curves when the projection mix
  changes;
- let the curve final stage consume the selected year and projection slice when
  the visible curve geometry depends on that state.

## WebGL2

- the current final-country path uses a render-to-texture WebGL2 contract:
  a fullscreen launch quad, an MRT framebuffer, fragment-shader compute and
  a readback step into Babylon-ready buffers;
- the final-country WebGL2 path requires the fullscreen VAO to remain bound
  for the actual draw call; unbinding it before `drawArrays` produces an empty
  readback even when the textures and uniforms are valid;
- for the country pass, the counts texture is easiest to keep as a float
  sampler on the WebGL2 side; the WebGPU path can stay on its storage-buffer
  contract, but both backends should emit the same Babylon-ready `Float32Array`
  payload;
- that contract is intentionally generic so the future cone and curve final
  stages can reuse the same texture/attachment/readback boilerplate instead of
  rebuilding a one-off pipeline per pass;
- the historical `GPUComputer.calculate()` mental model still applies: one
  persistent runtime stays alive, a 2D table of inputs is traversed, and the
  replay only refreshes the affected stages;
- the WebGL2 path still pays a `ReadPixels` synchronization cost when the
  Babylon-ready data is read back on the CPU, so the current guidance is to
  minimize replay frequency rather than expect the readback to disappear;
- the context should be created from a persistent canvas or offscreen canvas;
- a backend that can no longer produce a context must fail explicitly rather
  than recreating hidden one-shot canvases on each compute call.
- the 2D table traversal must stay compatible with a persistent canvas/context;
  changing the year updates the inputs and replays the affected passes, but it
  does not recreate the context.

## WebGPU

- the backend must follow the same persistence rule as WebGL2;
- shader modules must validate cleanly before the profile is reported as
  available;
- reduced Deno parity coverage now exercises the cone kernels directly and
  already caught a real WebGPU validation issue on small storage buffers;
- the cone backend now uses an explicit compute pipeline layout and a 32-byte
  floor for tiny storage buffers so those validation failures do not reappear on
  reduced fixtures;
- the backend should keep the device/context warm across successive frames and
  only rebuild when the profile changes or the route is disposed.
- the stage/input replay matrix lives in
  [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](browser-gpu-runtime-stage-matrix.md)
  and is the source of truth for deciding which passes must be replayed after
  a parameter change.

## Application and Workspace

- `app` and `workspace` should keep the selected backend warm while only year,
  projection, or display parameters change;
- the route layer should prewarm the compute session through a shared
  application helper so Babylon viewport setup stays separate from compute
  runtime setup;
- the UI should not auto-load a dataset at route entry;
- E2E tests should use bundled test datasets and explicitly cover CPU, WebGL2 and
  WebGPU paths.
- repeated UI edits that belong to the same interaction, such as the year rail
  or the projection rail, should be coalesced into one replay request instead
  of triggering a separate compute call for each sub-control;
- the heavy cone/country replay should keep the historical `dirty + tickCount`
  gate: mark the stage dirty immediately, wait for a few animation ticks, then
  run the expensive recomputation only if the interaction remains stable;
- the annual `t_min` cache should be filled opportunistically in the background
  whenever the runtime has spare capacity, so the next replay can reuse it
  without blocking the current interaction;
- annual cache entries stay year-keyed and carry only the internal compute
  payload for that year; angular values remain in radians, and human-facing
  controls perform any display conversion at the edge only;
- the dataset workspace should use the same replay coalescing model for
  compute-profile and cone-intersection toggles so one UI gesture does not
  schedule multiple backend runs;
- the curve final stage follows the same replay request as final cones when
  year or projection changes alter the visible curve slice, so the app does
  not split cone and curve refreshes into separate runtime passes;
- each route owns one persistent compute session, prewarms it on mount, and
  disposes it on unmount;
- Babylon support probing must use a throwaway canvas and never consume the
  render canvas itself, otherwise the viewport can self-sabotage its own
  context creation;
- `final-cones`, `final-countries` and `final-curves` are the places where
  projection formulas are applied for their respective final display layers,
  but the session that drives them must remain alive between recomputations.
  For WebGL2, prefer one shared MRT helper for these final stages so their
  runtime contracts stay aligned.
- the Babylon adapters must consume those final vertices directly; they should
  not reproject country, cone, or curve payloads on the main thread.
- the minimal replay stage for each user change is documented in the stage
  matrix and must drive the event handlers in `workspace` and `app`.
- the replay matrix also documents the country-boundary final-stage decision and
  the curve final-stage dependency on year / projection state.
- current migration gap:
  - the desired yearly dynamic cache contract is a year-keyed map that keeps
    `roadAlphaRadians`, `terrestrialLinks`, `cityLinkRanges`,
    `cityLinkDestinationIndexes` and `cityFastestTerrestrialAlphaRadians`,
    while `cityLinkOffsets` and `cityLinkCounts` stay internal;
  - the yearly dynamic alpha cache is already reused on the validation path,
    but the browser runtime still needs to keep that year-keyed cache as the
    canonical source when injecting uniforms / textures before replaying
    downstream passes;
  - the curve final stage is now explicit, but the browser runtime still needs
    the same event-driven cache injection path as the historical app so that
    year and projection changes can refresh uniforms / textures without
    rebuilding the persistent session;
- the final cone contract is already dense and final-stage based, and the
  Babylon app shell now consumes it through a maintainable cone-mesh adapter;
  the historical `coneMeshShader` path still matters as the reference for the
  stable triangle index buffer and the one-time topology build per city;
- the app cone adapter keeps the topology stable and only refreshes the
  per-city vertex payload when year, projection, or query focus changes;
- the annual cache is generated in background by `WarmingOrchestrator` using
  `requestIdleCallback` when available; it processes one year at a time and
  stores the warmed result in a year-keyed cache so the UI can remain usable
  while warming continues;
- the curve final stage should also maintain a year-keyed cache of curve
  prerequisites so the visible curve geometry can be replayed without
  redoing the whole curve setup when the year changes; the CPU side now
  exposes a dedicated annual cache helper for that stage;
- the `t_min` cache should follow the same opportunistic warming rule:
  populate it whenever background capacity exists, and never block the visible
  replay path waiting for it;
- current consumption of that annual cache is still uneven:
  - WebGPU currently uses the warmed annual rim as an optimization input for
    the cone pipeline, but `final-cones` is not yet fed from that cache as a
    first-class input;
  - WebGL2 currently consumes the ciseled buffer produced in the same frame,
    so it benefits from persistence at the runtime level but not yet from a
    shared annual cache hand-off into `final-cones`;
- the `rim_ecef` formula used by the annual cone path must stay identical
  between the Step 2Bis intersection pass and the Step 3 final emission pass;
  if a backend diverges, extract the formula into a shared helper before wiring
  the final shader;
- the target wiring is to make `final-cones` consume the warmed annual rim
  whenever it is available, and to fall back to the on-demand ciseled pass
  when the cache is missing;
- proposed flow:

  ```text
  year change
    -> warm annual cache in background
    -> if cache hit, inject annual ciseled rim into final-cones
    -> if cache miss, run ciseled-cones on demand and populate cache later
    -> final-cones emits display-ready geometry for the active projection mix
  ```
- the `curve-geometry` pass is live in WebGL2, WebGPU, and the application
  renderer; the open work is now parity validation and projection-contract
  cleanup rather than pass discovery;
- the canonical country emission stage is `final-countries`, and
  its vertices are consumed directly by the Babylon mesh adapter.
- the app country layer now uses a synthetic earth-map-plus-boundaries texture
  and a dedicated opacity slider, while a separate extrusion slider controls
  only the lower country layer.
- the app country extrusion ceiling is centralized from the historical
  `intrudedHeightRatio = 0.99` rule so the lower layer can be pushed toward the
  Earth center without drifting between adapters.
- the remaining runtime TODO is not the presence of the adapter, but the
  eventual convergence of this adapter with the historical low-level event
  model so that the same fluid update semantics are preserved end to end.
- WebGL2 feedback to carry forward for cones and curves:
  - use the same MRT + fragment-shader compute pattern for the final display
    passes;
  - keep the runtime persistent and only swap inputs between replays;
  - treat `ReadPixels` as the unavoidable CPU handoff point, not as a place to
    rebuild the backend or the Babylon scene;
  - keep the replay gate above the GPU layer so the expensive path is not
    triggered on every UI micro-change.

## Validation Snapshot

- Brave e2e on the bundled test datasets currently passes for both `app` and
  `workspace` across `CPU`, `WebGL2`, and `WebGPU`.
- the WebGPU runtime failure that previously blocked Brave was caused by WGSL
  syntax issues in `raw-cone-alphas` and `ciseled-cones`; those kernels now
  compile again.
- Firefox validation is deliberately left aside in this iteration so the
  runtime can be stabilized on the browser path that most directly exercises
  the GPU stack used for day-to-day validation.
