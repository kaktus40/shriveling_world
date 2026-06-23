# Dataset Change To Render Runtime

This document traces the runtime path from a dataset change to the visible
rendering of cones, curves, and country geometries.

It is intentionally operational:

- what is invalidated when the dataset changes;
- which caches are created or reused;
- which stages are replayed;
- where projection mix, year selection, and boundary decisions are applied;
- how the final geometry reaches Babylon.

## Scope

The document covers the live runtime used by `workspace` and `app`:

- CPU prepares the canonical dataset and the yearly dynamic cache;
- WebGPU and WebGL2 keep a persistent compute session alive for the route
  lifetime when the backend is available;
- the compute session is warmed on mount so browser kernels stay ready before
  the first user-driven replay;
- `final-cones`, `final-countries` and `final-curves` are the final display-oriented stages;
- country display is finalized by `final-countries`.
- The Babylon viewport starts without a visible globe shell; the globe and atmosphere are revealed only after a dataset is loaded and renderable geometry exists.
- The loading modal is reserved for explicit dataset validation. Year and
  projection changes must reuse the live runtime without reopening a modal.
- The country material is synthesized from the earth map plus the country
  boundary overlay drawn from `boundaries.json`.
- The country extrusion uses the historical two-layer model: the upper layer
  stays fixed, while the lower layer is pushed toward the Earth center up to
  the canonical application limit.

## End-To-End Order After A Dataset Change

When the user changes the dataset, the runtime must restart the data chain from
the top. The cached state from the previous dataset is not reusable.

1. Invalidate dataset-scoped state.
2. Rebuild the ingestion / base-network contract.
3. Recompute the prepared dataset.
4. Recompute `static-town-precompute`.
5. Start background warming for yearly dynamic state.
6. Recompute `dynamic-town-precompute` for the selected year.
7. Recompute `raw-cones-precompute`.
8. Recompute `cone-intersections-precompute`.
9. Recompute boundary / country data.
10. Recompute `final-cones-precompute`.
11. Recompute `final-countries-precompute`.
12. Recompute `final-curves-precompute`.
13. Create, update, or dispose Babylon meshes and overlays.

The live runtime stays alive after the dataset load. Year and projection
changes only refresh the affected inputs and replay the downstream stages; they
do not restart the loading flow.

## What Each Stage Contributes

### 1. Ingestion / Base Network

Responsibility:

- read the dataset files;
- validate and normalize the source content;
- assemble the lossless base network;
- emit the prepared dataset seed.

This stage must run again when the dataset changes.

### 2. Prepared Dataset

Responsibility:

- compact the dataset into stable indices;
- expose the canonical city list, edges, spans, and diagnostics;
- provide the static data needed by later stages.

The prepared dataset is the root of all downstream caches.

### 3. Static Town Precompute

Responsibility:

- build the persistent static geometry and indices;
- produce city NED->ECEF matrices;
- produce the topology invariants reused by the later passes.

This stage is expensive but dataset-scoped, so it should be reused until the
dataset changes.

### 4. Dynamic Town Precompute

Responsibility:

- build the year-specific dynamic state;
- compute road alpha values;
- assemble the yearly cache entry used by raw cones, curves, and downstream
  replay.

This stage is the canonical year-keyed cache root. The cache should be a map
or dictionary indexed by year.
When background time is available, the runtime should also warm the `t_min`
readback associated with the same year so the next replay can reuse it without
waiting for a blocking pass.

### 5. Raw Cones Precompute

Responsibility:

- compute raw cone parameters;
- inject the yearly dynamic state into the cone kernel;
- generate the raw cone buffers and per-azimuth values.

When only the year changes, the replay can start here because the yearly state
already exists in the dynamic cache.

### 6. Cone Intersections Precompute

Responsibility:

- ciseled cone computation;
- heuristic pruning;
- build the annual ciseled rim cache.

This stage can be expensive, so the annual ciseled rim is cached by year and
used later as an optimization input for `final-cones`.
The `t_min` readback produced here should also be cached opportunistically in
background so the next replay can reuse it as soon as the runtime has spare
capacity.

### 7. Boundary / Country Path

Responsibility:

- compute the GeoJSON boundary precompute contract;
- raycast the boundary against azimuth samples;
- decide whether the country limit is enabled at final emission time;
 

The country boundary toggle is intentionally applied at the final cone stage,
not at the raycast stage.

### 8. Final Cones

Responsibility:

- consume the ciseled rim, whether it comes from the current replay or from
  the annual cache;
- consume the boundary buffers;
- apply projection mix and projection settings;
- apply the shared final cone restriction mode for all cones in the frame:
  - `raw`;
  - `country-only`;
  - `cones-only`;
  - `country-and-cones`;
- emit the dense render-ready cone geometry.

`final-cones-precompute` is the place where the visible cone geometry is
finalized for all backend profiles.

### 9. Final Curves

Responsibility:

- consume the yearly curve cache;
- consume the selected projection mix;
- emit the final curve geometry slice visible in the app.

The curve path follows the same year / projection contract as the cones, but
its replay can stay isolated when only curve visibility changes.

### 10. Final Countries

Responsibility:

- consume the prepared country geometry;
- consume the boundary / clipping decision;
- apply the selected projection mix and settings;
- emit the dense render-ready country vertices already projected for Babylon.

`final-countries-precompute` is the target final stage for the country layer.
The final emission contract is canonical and Babylon-ready.
The app projection rail only exposes the parameters needed by the selected
projection at each end of the mix; the remaining settings stay internal to the
projection contract.
All angular quantities inside the runtime stay in radians. Degrees are only
used by the human-facing controls and examples.
The loading modal does not appear again when year or projection sliders move.

### 11. Babylon Rendering

Responsibility:

- convert final geometry into meshes and overlays;
- keep the topology stable;
- dispose obsolete Babylon meshes when the dataset, topology, or render layer
  changes;
- create the Babylon meshes as soon as phase 2 has enough stable topology to
  allocate them, and no later than the end of phase 2;
- refresh vertex payloads instead of rebuilding the full mesh topology when
  only the replay state changes.

The renderer consumes the final outputs. It must not own the compute contract.

### Babylon Mesh Lifecycle

The Babylon-side mesh lifecycle is separated from compute but synchronized with
the pipeline.

- Early in phase 2, once the static topology is known, the renderer may create
  or rebind the stable mesh shells.
- By the end of phase 2, the meshes must already exist or be ready to accept
  the later cone, curve, and country payloads.
- When the dataset changes, obsolete meshes are disposed before the new dataset
  is committed to the scene.
- New meshes are created or rehydrated from the new topology.
- Final geometry payloads are injected only after the compute chain reaches
  `final-cones-precompute`, `final-countries-precompute` and
  `final-curves-precompute`.
- The country and cone meshes keep the historical world-map texture contract:
  UVs are derived from geographic coordinates and the Babylon materials reuse
  the shared earth map texture.
- The country mesh uses one synthetic texture in app: the earth map is the
  base, the country boundaries are drawn in black with a white outline, and
  the material opacity is controlled by the country slider.
- The country extrusion slider only adjusts the lower country layer; the upper
  country layer remains fixed to preserve the historical shape contract.
- The dataset loading modal is not reused for replay interactions; the compute
  session remains warm and the meshes are refreshed silently on year or
  projection changes.

This keeps Babylon on the presentation side: it owns allocation, update, and
disposal of meshes, but never the calculation of the geometry itself.

## Cache Model

### Annual Dynamic Cache

Key:

- year

Value:

- road alpha radians;
- city link offsets and counts;
- destination indexes and azimuth values;
- yearly cone / curve precompute values;
- annual `t_min` readback when available.

Producer:

- `dynamic-town-precompute`

Consumers:

- `raw-cones-precompute`
- `final-curves-precompute`

### Annual Ciseled Rim Cache

Key:

- year

Value:

- annual ciseled rim data ready for final cone emission.

Producer:

- `cone-intersections-precompute`
- background warming helper when the cache is not yet populated

Consumers:

- `final-cones-precompute`

### Curve Cache

Key:

- year

Value:

- curve control / replay prerequisites for the selected projection mix;
- annual curve geometry prerequisites and cached curve vertices when
  precompute can be reused.

Producer:

- dynamic yearly precompute path;
- `final-curves-precompute` when the curve cache is populated on demand.

Consumers:

- `final-curves-precompute`

## Replay Rules

The goal is to avoid restarting the runtime unless the dataset or backend
profile changes.

| Change | Minimal replay point | Why |
| --- | --- | --- |
| dataset | ingestion / base-network | The whole dataset contract changes. |
| year | raw-cones-precompute | The yearly cache already exists, so only downstream passes need replay. |
| projection mix | final-cones-precompute | Projection start/end settings are applied at final cone emission; the same contract is also replayed by the final country and final curve stages when their render payloads depend on the projection pair. |
| shared final cone restriction mode (`raw`, `country-only`, `cones-only`, `country-and-cones`) | final-cones-precompute | The restriction mode only changes the final cone emission contract for all cones in the frame, not the upstream yearly or boundary caches. |
| country projection mix / country finalization settings | final-countries-precompute | The country layer is finalized independently once the country contract is available, using the selected start/end projection settings. |
| projection mix with curve visibility | final-curves-precompute | Curves consume the selected projection pair and the curve-specific parameters. |
| country boundary flag | final-cones-precompute | The country limit is decided at final emission. |
| cone heuristic | cone-intersections-precompute | The ciseled rim and downstream geometry change. |
| profile | backend-specific warm runtime | Keep the dataset, swap the compute backend. |

## Background Warmup

The caches are not meant to block the UI.

The expected warmup model is:

- create the persistent compute session on route mount;
- warm the runtime in the background;
- generate the yearly dynamic cache opportunistically;
- generate the annual ciseled rim cache in background when possible;
- keep the final cone restriction mode as a single canonical parameter, distinct from the cone intersection strategy;
- inject cached inputs into `final-cones` or `final-curves` when they are
  available;
- fall back to the on-demand replay path when a cache entry is missing.

This makes the application usable even when the user lands on an unwarmed year.

## Replay Timeline

```mermaid
flowchart LR
    A[Dataset change] --> B[Invalidate dataset-scoped state]
    B --> C[Ingestion / base-network]
    C --> D[Prepared dataset]
    D --> E[Static town precompute]
    E --> F[Background warmup]
    F --> G[Dynamic town precompute<br/>year-keyed cache]
    G --> H[Raw cones precompute]
    H --> I[Cone intersections precompute]
    I --> J[Annual ciseled rim cache]
    I --> K[Boundary / country path]
    K --> L[Final cones precompute]
    L --> M[Final curves precompute]
    M --> N[Babylon meshes / overlays]

    F -. when available .-> J
    G -. year change reuses .-> H
    J -. cache hit .-> L
    G -. curve year slice .-> M
```

## Year Change Path

```mermaid
sequenceDiagram
    participant UI as User Interface
    participant RT as Persistent Runtime
    participant DY as Dynamic Town Cache
    participant CO as Cone Pipeline
    participant FC as Final Cones
    participant CV as Final Curves

    UI->>RT: change year
    RT->>DY: read year-keyed cache
    alt cache hit
        DY-->>RT: dynamic state for year
    else cache miss
        RT->>DY: warm or compute the year entry
        DY-->>RT: dynamic state for year
    end
    RT->>CO: replay raw cones
    RT->>CO: replay cone intersections if needed
    RT->>FC: inject annual ciseled rim when available
    RT->>CV: inject curve prerequisites for year
    FC-->>UI: updated cone geometry
    CV-->>UI: updated curve geometry
```

## Cache And Replay Overview

```plantuml
@startuml
title Dataset to Render Runtime

component "Dataset change" as dataset
component "Ingestion / base-network" as ingest
component "Prepared dataset" as prepared
component "Static town precompute" as staticTown
component "Dynamic town cache\\n(year-keyed)" as dynamicCache
component "Raw cones precompute" as rawCones
component "Cone intersections precompute" as coneIntersections
component "Annual ciseled rim cache\\n(year-keyed)" as rimCache
component "Boundary / country path" as boundary
component "Final cones" as finalCones
component "Curve cache\\n(year-keyed)" as curveCache
component "Final curves" as finalCurves
component "Babylon renderer" as renderer

dataset --> ingest
ingest --> prepared
prepared --> staticTown
staticTown --> dynamicCache
dynamicCache --> rawCones
rawCones --> coneIntersections
coneIntersections --> rimCache
coneIntersections --> boundary
rimCache --> finalCones
boundary --> finalCones
dynamicCache --> curveCache
curveCache --> finalCurves
finalCones --> renderer
finalCurves --> renderer
@enduml
```

## Country Path Notes

The country path is intentionally split into two layers:

- the boundary / raycast contract, which prepares the geometry inputs;
- the final emission contract, which decides the clipping and projection mix.

The country path is now fully represented by `final-countries-precompute`.

## Related Documents

- [Browser GPU runtime notes](browser-gpu-runtime-notes.md)
- [Browser GPU runtime stage matrix](browser-gpu-runtime-stage-matrix.md)
- [Precompute dataflow CPU/GPU](precompute-dataflow-cpu-gpu.md)
- [Event-driven replay summary](event-driven-replay-summary.md)
