# Shriveling World — General Specification (GPGPU-first rebuild)

## 1. Status and purpose

This document is the **single normative general specification** for the Shriveling World GPGPU-first rebuild. It defines the product scope, the scientific model, the runtime contracts, the core/display boundary, the interaction model, and the rules that detailed design and tests must follow.

This is a blank-slate rebuild. Historical code and historical documents may be used only as source material for recovering product behavior and scientific intent. They are not implementation constraints.

Detailed per-generator contracts, numbered requirements, acceptance criteria, and requirement-to-test traceability belong to `detailed-specification.md`. Test execution records belong to the test notebooks.

## 2. Product scope

### 2.1 Functional parity target

The rebuild targets full historical functional parity:

- load a dataset (CSV + GeoJSON) and prepare a 3D geographical time-space model;
- display countries, cities, transport network curves, cones, and labels;
- support year changes and projection changes;
- support city search, hover, selection, inspection, and explicit camera focus;
- support model/scene controls (visibility, cone/country/curve parameters, projection parameters);
- run with compute profiles `webgpu` and `webgl2`;
- support both `Babylon.js` and `Three.js` scene adapters from the start.

### 2.2 Non-goals / constraints

- No compatibility with legacy runtime APIs.
- No silent data coercion for structural dataset errors.
- No scientific calculation inside UI or renderer adapters.
- No CPU readback in production for rendering data; readback is allowed only in `test`/`debug` modes.
- No mandatory multi-year cache. Memory is budgeted around dataset invariants plus the currently displayed annual payload.

## 3. Core / display boundary (reusable core)

The project is split into a reusable core and replaceable presentation layers.

### 3.1 Reusable core (no DOM, no Vue, no renderer dependency)

The core owns:

- dataset ingestion, validation, normalization, and compact prepared data;
- scientific model formulas and invariants;
- generator manifest validation and dependency DAG;
- orchestration (dirty propagation, coalescing, minimal replay, atomic publication);
- compute execution abstraction (`webgpu`, `webgl2`, CPU oracle for tests);
- memory ownership/lifetime rules;
- query/index lookup for search and city inspection;
- public API, events, and published state references.

The core must be reusable in another project without Vue or a 3D renderer.

### 3.2 Display layer (adapters/UI)

The display layer owns:

- Vue UI controls and panels;
- Babylon.js and Three.js adapters;
- picking/hover/highlight/camera focus/barycenter orbit target/`autoFitScreen` on projection changes/camera mode (`orthographic` default vs `perspective`)/zoom-reactive resizable `TimeSpaceScale`/draggable semi-transparent `ArcsLegend`/tooltip rendering behavior;
- view-only scene controls (`lightAmbient`, `lightIntensity`, `lightAzimuthDeg`, per-mode `modeColors` and `modeCurveShapes` `smooth`/`broken`/`ignore` where `ignore` excludes the mode from `SMax` and the time-space model, `SMax`/`SRoad`/`SpeedRatio: x ...` display, `useSaddleTexture`/`saddleColor`);
- worker/UI wiring;
- consuming published outputs from the core.

Adapters never recompute scientific values. They only map published geometry/metadata to engine objects.

### 3.3 Public API surfaces (general)

The detailed API signatures are defined in the detailed specification. The general spec requires these surfaces:

- **Core session API**: `createOrchestrator({ sceneContext, profile, mode, generators?, textures?, logger? })` (supports multiple independent orchestrator instances on the same web page, each with its own dataset and Babylon.js or Three.js renderer) and `loadDataset({ geojson, csvFiles })` (accepting URLs or in-memory buffers), plus `dispose()`, event subscription, published state getters, model/scene parameter updates, and city search/selection/focus/inspection.
- **Generator/compute interface**: `init(context)` / `run()` / `dispose()` according to manifest; expose profile capabilities via `gpuFramework`; support `production`, `test`, and `debug` modes.
- **Scene adapter interface**: mount/attach, initialize scene lights and textures (countries, cones, curves), apply published geometry/state, update view-only state, resolve picking to entity identifiers, dispose resources.

### 3.4 Target module layout

```text
src/
  contracts/                     # Framework-independent TypeScript/Valibot contracts (no runtime logic)
  core/                          # ShrivelingCore, Orchestrator (DAG, dirty tracking, coalescing, replay)
  compute/
    gpuFramework/                # Shared WebGPU & WebGL2 context, shader/program cache, buffer management
      index.ts
      webgpu/
      webgl2/
    generators/<generator-id>/   # Self-contained generator folders (manifest, index.ts, code, shaders/)
  geometry/                      # Geographic, spherical, and triangulation utilities
  workers/                       # Dataset & query workers
  scene/
    babylon/                     # Babylon.js adapter
    three/                       # Three.js adapter
```

The API must expose stable typed identifiers (`cityIndex`, `cityCode`, edge identifiers as defined by detailed spec) and read-only getters/facades over compact prepared/indexed data (for example `city.transportNet(year)` filtering indexed transport edges for a city). It must not expose mutable internal buffers or GPU handles for external mutation, and it must not create a global runtime memory snapshot.

## 4. Canonical scientific model and formulas

This section defines the model that rendering must represent. Formulas are normative at the general level; detailed numeric layouts and generator-level contracts are specified in the detailed spec.

### 4.1 Coordinate systems and conventions

- **Geographic input**: latitude/longitude in degrees (WGS84-like geodetic input as provided by datasets), converted to radians for computation.
- **Canonical Earth-Centered Earth-Fixed (ECEF) frame** (right-handed, standard):
  - `x = R * cos(phi) * cos(lambda)`
  - `y = R * cos(phi) * sin(lambda)`
  - `z = R * sin(phi)`
  - where `phi` is latitude, `lambda` is longitude, `R` is Earth radius in meters.
- **Local NED basis** at a city (`phi`, `lambda`):
  - `north = (-sin(phi)*cos(lambda), -sin(phi)*sin(lambda), cos(phi))`
  - `east  = (-sin(lambda), cos(lambda), 0)`
  - `down  = (-cos(phi)*cos(lambda), -cos(phi)*sin(lambda), -sin(phi))`
- **Summit / city reference point**: `summit = R * (cos(phi)*cos(lambda), cos(phi)*sin(lambda), sin(phi))`.

Renderer coordinate conversion is applied only at the scene-adapter boundary (or mesh/model transform), never inside domain/compute generators:

- Three.js mapping: `(x, y, z)_ecef -> (x, z, -y)` (project convention, applied once).
- Babylon.js mapping: same ECEF-to-engine axis mapping plus handedness adaptation as required by the adapter, applied once.

### 4.2 Units

- Distances/lengths: meters (m) in compute; kilometers may be used only as explicitly labeled inputs.
- Angles: radians in compute unless a UI control is explicitly defined in degrees.
- Speeds: meters/second (m/s) in compute; km/h inputs are converted by `mps = kph * 1000 / 3600`.
- Years: integer year values.

### 4.3 Pair metrics (city pair)

For cities `i` and `j` with ECEF unit direction vectors `u_i`, `u_j` and NED basis `(N_i, E_i, D_i)` at `i`:

- `dot = clamp(u_i . u_j, -1, 1)`
- `theta = acos(dot)` (great-circle angular distance, radians)
- tangent direction at `i` toward `j`: `t = u_j - dot * u_i`
- azimuth at `i` toward `j`: `azimuth = atan2(E_i . t, N_i . t)` normalized to `[0, 2*pi)`

The nominal implementation does not require a persistent dense pairwise table. Pair metrics may be streamed/recomputed on demand, but all consumers must observe the same metric definition and deterministic tie-break rules.

### 4.4 KNN / sectors / spiral ordering

- `neighborLimit = min(cityCount - 1, 100)`.
- `maxSectors = 36`.
- `coneSectorCount` is constrained to factors of 36: `1, 2, 3, 4, 6, 9, 12, 18, 36`.
- `kSelectedNeighbor <= neighborLimit`.

KNN construction rule (normative):

1. For each city, evaluate all candidate cities (exhaustive over destinations) and classify by sector.
2. Keep the best candidates per sector using deterministic ordering:
   `(distanceRadians ascending, azimuthBits ascending, destinationCityIndex ascending)`.
3. Build the final selected neighbors by **spiral ordering around the city**: iterate sectors in circular order and take one candidate per turn (depth layer), repeating until `neighborLimit` valid neighbors are collected or candidates are exhausted.
4. Regrouping from 36-sector base to `coneSectorCount` preserves the same deterministic ordering and spiral semantics.

Azimuth quantization (`azimuthBits`) is used for deterministic comparisons/packing. The canonical format is unsigned 32-bit ascending quantization: `azimuthBits = min(2^32 - 1, floor(normalize(azimuth) / (2*pi) * 2^32))`, where `normalize(azimuth)` maps to `[0, 2*pi)`.

The global cone length is `L = R * min(0.99, 2 * maxPairDistanceRadians)`, where `maxPairDistanceRadians` is the maximum `theta` over all city pairs (`L = 0` when fewer than two cities exist).

### 4.5 Annual transport and alpha model

For a year `y` and transport mode `m`:

- Mode speed is a yearly value after dataset preparation/equation (missing-year interpolation/extrapolation as defined in section 5.4).
- **Mode exclusion (`ignore`)**: modes selected as `ignore` (`excludedModeDenseIndexes`) are excluded from the time-space model for that configuration; non-road ignored modes are assigned `modeAlpha = -1` (inactive sentinel) and do not contribute to `Vmax(y)` (`SMax`). Thus, ignoring `Air` promotes the fastest remaining active mode (e.g., `HST`) to `SMax(y)`.
- `Vmax(y)` (`SMax(y)`) is the maximum modeled speed over active, non-ignored modes in year `y`.
- `Road` (`SRoad(y)`) is the terrestrial reference mode. Active terrestrial modes slower than `Road` are clamped to `SRoad(y)` (with diagnostic counts).
- `SpeedRatio(y) = SMax(y) / SRoad(y)` (displayed in bold as `SpeedRatio: x <ratio>` under `Layers & Arcs`).
- Alpha (slope parameter) for an active mode:
  - `alpha(y,m) = atan(sqrt((Vmax(y) / V(y,m))^2 - 1))` when `V(y,m) > 0` and `V(y,m) <= Vmax(y)`.
- `roadAlpha(y)` is the alpha of the road/reference mode for year `y` (fallback `pi / 2` when inactive).

Inactive or ignored modes for a year are represented by a negative sentinel (`-1`) in prepared annual tables.

Edge activity rule: an edge is active in year `y` when `eYearBegin <= y <= eYearEnd` (with `eYearEnd = dataset lastYear` when source end is empty).

For terrestrial link selection toward a cone azimuth, the selected alpha is the minimum alpha among active matching candidates (fastest effective mode), with deterministic tie-break rules.

### 4.6 Cone model

A cone is sampled by azimuth rings around the city local frame.

- `N = azimuthSampleCount` samples.
- Sample azimuth: `theta_i = 2*pi*i/N`.
- Raw cone radius/length uses `coneLengthMeters` (from static KNN/pair metrics stage; see model pipeline).
- Local rim direction (NED): `v_ned = L * (cos(alpha)*cos(theta_i), cos(alpha)*sin(theta_i), sin(alpha))`.
- `alpha >= 0` by construction. `sin(alpha)` is applied on the `down` axis (toward Earth center), matching the historical scientific model (`alpha = 0` gives a flat/horizontal rim; larger alpha inclines toward the center).
- Rim point in ECEF: `rim = M_city * (v_ned, 1)` where `M_city` is the city NED->ECEF matrix.

`smoothstep` is used for azimuthal interpolation between selected link alphas (same mathematical behavior as historical model), with a documented epsilon policy.

Three `coneShapeMode` variants control how city cones are shaped:

- `road-only` (default): every city cone uses uniform `roadAlpha(y)` on all azimuths, keeping terrestrial arcs clearly visible.
- `deformed` (*Saddles from fast terrestrial modes*): base cones remain `road-only` (`roadAlpha(y)`) with uniform cone texture/color, and `terrestrial-corridor-surface` adds volumetric saddle meshes descending from active terrestrial arcs onto the base cones.
- `fastest-terrestrial` (*Cone slope by fastest terrestrial mode*): each city cone takes uniformly the slope `min_m alpha(y, m)` of its fastest active connected terrestrial mode (or `roadAlpha(y)` if none).

#### 4.6.1 Cone-cone intersections and seam stitching

For each city ray, intersections with selected neighboring cones are evaluated and the nearest valid intersection distance is kept (`tCones`).

Two generator implementations are maintained for this stage:

- `cone-intersections-exhaustive` (reference): exhaustive face/ray evaluation.
- `cone-intersections-o7` (optimized): exact 2D horizontal-disk (`r_2d <= L`) `[tEnter, tExit]` azimuth-arc culling in neighbor local NED (`cross2d`-oriented), guaranteeing exact parity with exhaustive even when `alpha` varies strongly around a cone (`0..89.8 deg`).

In `fastest-terrestrial` mode, `ignoreSteeperEngulfed` is enabled: a shallower cone (e.g., connected to `HST`) skips clipping against an engulfed steeper neighbor cone (e.g., `Road`-only) whose apex lies inside/below its surface, filling the void beyond the engulfed city.

Both intersection generators share the same manifest contract and produce equivalent outputs within documented tolerances. The exhaustive generator remains available for parity tests and benchmarks.

To eliminate triangular gaps at triple junctions (where adjacent cone rays switch hit targets between neighbor cones or country borders, especially at lower `coneFacetCount`), `cone-seam-stitch` (`REQ-GEN-026`) binary-searches the exact 3D transition point `P*` along the arc `[theta_i, theta_{i+1}]` and splits the boundary triangle so adjacent cones share identical 3D corner vertices.

```mermaid
flowchart LR
  SCM["static-city-matrices"] --> TSA["time-space-anamorphosis\n(0..100% ETG-MDS)"]
  SA["speed-alpha-table\n(ignore exclusions)"] --> TSA
  TSA --> RC["raw-cones"]
  RC --> CI["cone-intersections-o7 / exhaustive"]
  CI --> CG["cone-geometry\nmin(tRaw, tCones, VI)"]
  TP["border-raycast-tpays\nN=360 continuous"] --> CG
  CG --> CSS["cone-seam-stitch\n3D triple-junctions"]
  CSS --> CP["cone-projection"]
  TSA --> TA["terrestrial-arcs"]
  TA --> TCS["terrestrial-corridor-surface\n4 saddle profiles + mask"]
  TCS --> CP
```

### 4.7 Country border intersection (`tPays`) and cone restriction

`tPays` is the angular distance from the city to the nearest relevant country contour intersection for a given azimuth, expressed in radians. To avoid recomputing raycasts on `azimuthSampleCount` changes, `tPays` is computed once at `dataset` scope for `N = 360` (1° steps) and sampled continuously (`sampleTpaysContinuous`: linear interpolation between adjacent degree bins with `0°/360°` wrap-around) so borders remain smooth at any `coneFacetCount` and in all projections.

For contour edge `A -> B` and great-circle plane normal `N_gc` for azimuth `theta`:

- `N_gc = normalize(n x (cos(theta)*north + sin(theta)*east))` (with city local basis)
- intersection parameter on edge: `k = -(A . N_gc) / ((B - A) . N_gc)`, valid when `k in [0,1]`
- intersection point: `p = normalize(A + k*(B-A))`
- angular distance candidate: `d = acos(clamp(u_city . p, -1, 1))`

Only the azimuth-consistent intersection side is valid (`dot(p, direction(theta)) > 0`) to avoid antipodal matches.

The `tPays` to visible cone length conversion (in the plane containing city, center, and ray intersection) is:

- `VI = R_earth * sin(tPays) / cos(tPays - alpha)` when valid
- `VI = +infinity` when no intersection, or when `tPays >= pi/2 + alpha`, or when the denominator is invalid for the domain.

Restriction modes (normative):

- `raw`: use raw cone geometry (bounded by cone length rules)
- `cones-only`: use `tCones`
- `countries-only`: use `VI`
- `countries-and-cones` (default): use `min(tCones, VI)` (and raw length bound as applicable)

Per-mode active year bounds (`activeYearsByMode`) are derived from `[min(year), max(year)]` of each mode's speed series so inactive future modes do not affect `Vmax` in earlier years. Country extrusion is expressed as `0..90` % of `EARTH_RADIUS_METERS`, and `kSelectedNeighbor` defaults to `min(36, neighborLimit)`.

Final visible distance on a ray is the minimum allowed by the active restriction mode.

### 4.8 Curve model

Curves represent transport links in geographical time-space as cubic Bezier curves.

For an active edge between cities `A` and `B` with angular distance `theta` (radians), Earth radius `R`, yearly maximum modeled speed `Vmax(y)`, and edge modeled speed `Vmodel(y, m)`:

- relative speed factor: `speedRatio = (Vmax(y) * theta) / (2 * Vmodel(y, m))` (unit-consistent form in the detailed spec).
- desired arc length: `L_target = theta * R * speedRatio`.

The desired arc length is therefore computed from the edge's relative speed (compared to the yearly maximum speed): a slower edge yields a larger ratio and a longer curve.

Curve construction:

- endpoints are the two city reference points (surface/summit-derived points in the model frame);
- base intermediate control directions `P0_hat`, `Q0_hat` are derived from the chord geometry;
- intermediate control points are elevated by height `h` along the radial direction:
  - `P = P0_hat * (R + h)`
  - `Q = Q0_hat * (R + h)`
- the control-point height `h` is solved so that the cubic Bezier arc length matches `L_target`.

Height solving (normative):

- arc length is evaluated by numerical integration of `|B'(t)|` using **5-point Gauss-Legendre quadrature** on `[0, 1]`;
- `h` is precomputed per `(edge, year)` at `dataset` scope (`curve-height-precompute`, storing `Float32` `h[edge * yearCount + year]` with a negative sentinel when inactive) using an iterative secant solver (`h0 = 0`, `h1 = theta * R * max(1, speedRatio - 1) * 0.5`, tolerance `10 m`, max `50` iterations);
- if `speedRatio <= 1`, then `h = 0` (no inflation);
- Bernstein basis weights per curve sample are precomputed in `curve-topology`.

Modeled speed rules:

- terrestrial edges use terrestrial modeled speed (road/reference rules apply);
- aerial short links (threshold equivalent to 2000 km) use the adjusted modeled speed:
  - `Vmodel = R_earth_km * theta * speed / 2000` (unit-consistent form in detailed spec).

The renderer receives final curve geometry (polyline with line width as in `master`, 2-vertex-per-sample ribbon, or extruded tube with `arcThickness` in `1..50` at `100 m` radius step, `coneFacetCount / 3` cylinder facets, and matching endpoint spheres when `arcThickness > 1`) without changing `curve-geometry`. Curve projection follows the same projection-stage rules as other geometries.

#### 4.8.1 Terrestrial broken arches and Saddle corridor surfaces

- **Terrestrial broken arches (`terrestrial-arcs`, `REQ-GEN-025`)**: for each active undirected terrestrial edge faster than `Road` (`mIdx != roadDenseIndex` and `terrestrial == 1`), deduplicated by `(min(o, d), max(o, d), mode)`, the midpoint is depressed radially to:
  - `depth = min(0.9 * R, 0.5 * R * theta * tan(alpha(y, m)))` (`r_mid = R - depth`) when `alpha > 0`;
  - fallback `R + 4000 m` when `alpha` is unavailable.
  Each edge may be rendered as a V-shaped broken arch (`smooth == false`) or cubic-interpolated curve (`smooth == true`), or excluded when set to `ignore`.
- **Volumetric saddles (`terrestrial-corridor-surface`, `REQ-GEN-027`)**: in `deformed` (*Saddles from fast terrestrial modes*) mode, a transverse corridor mesh descends from each active terrestrial arc drawn **below** the city plane (`modeArcElevations != "above"`) onto the underlying `road-only` cones (`r_cone = min(r_arc, R - min(0.9 * R, hypot(s_end, latOffset) * tan(roadAlpha)))`):
  - normalized transverse coordinate `u = |j| / K ∈ [0, 1]`, with 4 selectable cross-section profiles:
    - `ogive`: `f_prof(u) = u^2`
    - `smooth`: `f_prof(u) = 3u^2 - 2u^3`
    - `angular`: `f_prof(u) = u`
    - `far-cone`: `f_prof(u) = u` with `2.5x` lateral corridor width
  - **2-segment cone-wall alignment**: at both city endpoints (`s <= 2` and `s >= P - 3` when `P >= 6`), `w_mid = 0` so the first two and last two longitudinal segments remain strictly aligned on the cone walls (`f = u`), then blend smoothly (`w_mid = sin(pi * (s - 2) / (P - 5))`) to the selected profile at mid-span.
  - **Node junction continuity & cone clamping**: every saddle sample radial distance `r_sample` is clamped to `max(r_sample, max_c r_cone_c)` over underlying city cones so no saddle facet protrudes beneath the cone surface.

### 4.9 Projection model

The system supports blending between two projections (`start`, `end`) with `percent` in `[0,100]`.

- Projection changes transform geometry coordinates but do not invalidate scientific dataset invariants or topology unless a projection parameter explicitly requires topology-dependent recomputation (none by default).
- `mix(startProjection(p), endProjection(p), percent/100)` is applied consistently to projected outputs.

The detailed spec defines the supported projection list, parameter schemas, and numerical fallbacks.

### 4.10 Time-Space Anamorphosis + Shriveling hybrid (`time-space-anamorphosis`)

When `anamorphosisPercent` (`0..100%`, default `0%`) is greater than `0`, `time-space-anamorphosis` (`REQ-GEN-028`) couples horizontal MDS displacement with vertical cone slopes while preserving the **Geographical Time-Space (ETG)** invariant (3D segment lengths remain proportional to travel durations):

1. **Pinning on `SMax`**: any city connected to an active edge at the yearly maximum speed `SMax(y)` (`speed >= 0.999 * Vmax(y)`) is **pinned** (`0` horizontal displacement, pure `100%` Shriveling). If all cities are connected to `SMax`, MDS cannot deploy (`movedCityCount = 0`).
2. **Spherical MDS on unpinned cities**: unpinned cities undergo damped spherical stress-majorization toward their ETG travel-time distances `d*_ij = d_geo(i,j) * (Vmax(y) / V(y,m))`, blended by `lambda = anamorphosisPercent / 100` (`u'_i = normalize((1 - lambda) u_i + lambda u^MDS_i)`).
3. **Directional cone slope coupling**: for each active terrestrial link `(i -> j)` with original distance `d_ij` and deformed distance `d'_ij`, the directional slope becomes:
   - `cos(alpha'_ij) = clamp((d'_ij / d_ij) * cos(alpha_ij), cos(89.8 deg), 1.0)`
   - `alpha'_ij = acos(cos(alpha'_ij))`
   so outward MDS displacement (`d'_ij > d_ij`) lowers the cone slope (`alpha'_ij < alpha_ij`, tending to `0` at full ETG anamorphosis), producing directionally deformed cones consistent with ETG.

## 5. Dataset model and validation rules

### 5.1 Operational dataset rule

Exactly one dataset is operational at a time. No `datasetVersion` is required in runtime contracts.

Loading a new dataset:

1. Parse and structurally validate the new source.
2. Keep the previous published scene visible until structural validation succeeds.
3. After structural validation succeeds, clear previous scene primitives and release previous dataset-specific resources.
4. Prepare the new dataset and publish the new scene atomically.
5. If structural validation fails, keep the previous dataset/scene and publish diagnostics.
6. If preparation fails after structural validation, leave no partially published scene; publish an explicit error state.

Dataset loading is not cancellable.

### 5.2 Required and optional inputs

- Required:
  - `cities.csv`: `cityCode` (unique integer), `cityName` (string), `latitude`, `longitude` (geodetic degrees); `radius` is **optional**.
  - `transportModes.csv`: `name` (exactly one case-insensitive `road` mode with `terrestrial = 1`), `code` (number), `terrestrial` (`0 | 1`).
  - `transportModeSpeeds.csv`: `year` (number), `transportModeCode` (number), `speedKPH` (number).
  - `transportNetwork.csv`: `eYearBegin` (number), `eYearEnd` (number or empty; empty means still open), `cityCodeOri` (number), `cityCodeDes` (number), `transportModeCode` (number).
- Optional: GeoJSON countries/contours (outer boundaries only) and optional CSV tables (`populations`, enrichments) whose only schema constraint is having a `cityCode` column.

Target volumetrics: typical dataset `<= 5,000` cities, `3-4` links per city (`~20,000` directed edges), year span `~130` years, `< 20` modes; extreme benchmark dataset `175,066` edges / `160` speed entries.

### 5.3 Validation and diagnostics

- Every CSV file is inspected (delimiter/header/rows/columns).
- Structural errors are reported with source file, line, column, and value.
- No silent row dropping for structural errors.
- Ambiguous CSV dialect detection blocks loading and requests explicit user configuration.
- Enrichment joins are strict on `cityCode`:
  - unknown `cityCode` references are diagnostics;
  - duplicate enrichment keys/rows are handled according to table contract (detailed spec) and never by silent overwrite.

### 5.4 Normalization and prepared data

Prepared data is the compact, deterministic handoff used by compute/query:

- cities sorted by `cityCode` ascending (stable index mapping);
- coordinates converted to radians;
- speeds converted to m/s;
- modes sorted by `code` ascending with dense mode indices and lookup tables;
- transport edges normalized to dense city/mode indices and year bounds, keeping source row order;
- `lastYear` is the maximum year across all speed samples and network boundaries (`eYearBegin`/`eYearEnd`); empty `eYearEnd` defaults to `lastYear`;
- yearly speed series equation per mode using historical rule:
  - linear interpolation between known points;
  - first known value before first point;
  - linear extrapolation from last two points after last point;
  - constant when only one point exists;
  - duplicate speed years are rejected (`DATASET_INVALID`);
- enrichment tables are joined strictly by `cityCode` (plus `year` when the table has a `year` column): unknown codes and duplicate keys are rejected, source rows are preserved as cell arrays, tables are sorted by filename, and per-city lookup uses compact CSR typed arrays (no per-city object instance);
- prepared structures use typed arrays (SoA) so equal inputs produce byte-equivalent prepared output.

Raw CSV text is released after successful preparation unless explicitly retained for debug diagnostics. A diagnostic hook (`retainedRawCsvBytes`) returns `0` when raw tables are released and reports retained bytes when debug retention is enabled.

### 5.5 Worker boundary and dataset loading controller

- Dataset classification, CSV parsing, structural validation, preparation, and enrichment indexing run behind a message-based worker boundary (`src/workers/dataset-worker.ts` handler, `dataset-client.ts` client; browser module Worker entry `dataset.worker.ts`).
- Loading is two-phase: `validate` (classify/parse/structural validation) then `prepare` (normalization + enrichment index). The controller keeps the previous published dataset and scene visible during validation. After validation succeeds it clears old scene resources and drops the previous published dataset reference (no rollback); only successful preparation publishes the new dataset atomically. A preparation failure leaves no partial new dataset and enters an explicit error state.
- Errors carry `code`, `message`, `source`, `fatal`, pipeline `phase`, and CSV `diagnostics` (file/line/column/value). Post-validation preparation failures are reported as `DATASET_INVALID` with `phase: "prepare"`.
- Loading is not cancellable: there is no cancel request or cancelled state; concurrent load/replace requests are rejected explicitly with `RUNTIME_FAILURE`. Pending raw CSV input is released after preparation (success or failure), on discard, on dispose, or after an inactivity timeout (default 30 s), unless debug retention was requested.
- Progress messages are emitted per phase (`classify`, `parse`, `validate`, `prepare`, `enrichment`) and can be consumed through callbacks on validate/prepare or `onProgress` on the controller.
- Prepared typed-array buffers are transferred to the client with `Transferable` buffers to avoid structured-clone copies; non-prepared responses transfer nothing.
- CPU/GPU load overlap: independent CPU work (`country-tessellation`, `enrichment-index`) may overlap in the worker with initial GPU precompute (`static-city-matrices`, `cone-length-knn-base`, `border-raycast-tpays`) as soon as `cityLonLatRadians` and `contourPoints` are ready.
- Identifier/year integer cells are validated in signed int32 range (`parseStrictInt32`), matching the `Int32Array` storage used by prepared data.
- A test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`, `src/workers/smoke-hook.ts`) wires the module Worker for E2E checks; production UI wiring arrives with the UI shell lot. It also reports per-phase progress and a transferred prepared array (`firstCityCode`) to verify transfer behavior.

### 5.6 Static geometry generators

- `contour-nvectors` (REQ-GEN-004): reads GeoJSON `Polygon`/`MultiPolygon`/`Feature`/`FeatureCollection`, strips one closing duplicate point from GeoJSON rings, rejects closed rings at the lower-level ring builder, optionally simplifies redundant micro-segments within a documented angular tolerance, densifies each great-circle edge so segment angle is at most `maxSegmentRad`, and emits unit ECEF `contourPoints` (`Float64Array` stride 4: `x,y,z,contourIndex`) with `contourMeta` offsets, feature/polygon/ring indices, and point count in deterministic order.
- `city-contour-index` (REQ-GEN-005): spherical winding point-in-ring test with boundary inclusion (epsilon 1e-12) and per-contour spherical-cap prefilter; emits first containing contour index or `-1` as `Int32Array`.
- `country-tessellation` (REQ-GEN-006): local azimuthal equidistant projection around the contour, offset lattice of step `spacing`, Delaunator triangulation, centroid filter that excludes triangles outside exterior rings or inside holes, and unit ECEF topology output (`vertices` `Float64Array` stride 3, `indices` `Uint32Array`, counts) deterministic for equal inputs.
- Each generator lives in its own folder `src/compute/generators/<generator-id>/` with its manifest and `index.ts` entry point; spherical utilities live in `src/geometry/`.

### 5.7 Static city matrices and KNN base

- `static-city-matrices` (REQ-GEN-007): for each city in `[lonRad, latRad]` order, builds a column-major NED->ECEF `mat4` (`Float64Array` stride 16) with columns `[N, E, D, summit]`, where `N`, `E`, `D` are the local unit axes (`north x east = down`) and `summit = R * u` (`R = earthRadius`).
- `cone-length-knn-base` (REQ-GEN-008): exhaustively streams city pairs per origin (no persistent dense pairwise table), computes `theta = acos(clamp(dot))`, local-NED azimuth, and uint32 `azimuthBits`; keeps sector candidates ordered by `(distanceRadians, azimuthBits, destinationCityIndex)`; selects a compact fixed-stride `cityCount * neighborLimit` pool in spiral order (one candidate per sector per depth layer); emits `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)`. `neighborLimit` defaults to and is capped at `min(cityCount - 1, 100)`.

### 5.8 Annual tables, edge atlas, and border raycast

- `speed-alpha-table` (REQ-GEN-010): evaluates yearly mode speeds over an inclusive year span, clamps active terrestrial modes slower than Road to Road speed, emits year-major `modeSpeedMps` and `modeAlpha` (`atan(sqrt((Vmax/V)^2 - 1))`; inactive sentinel `-1`), and annual globals (`Vmax`, `roadModeIndex`, `roadAlpha` with `pi/2` fallback, `terrestrialMinAlpha`, `clampedCounts`). `yearSpanFromPrepared` derives the span from prepared speed/network bounds and `lastYear`.
- `edge-transport-atlas` (REQ-GEN-011): validates edge references and 16-bit year bounds, sorts records by `(origin, destination, mode, sourceOrder)`, and stores compact typed arrays for destination, dense mode index, canonical uint32 `azimuthBits`, radians azimuth/theta, packed years (low16 begin, high16 end), pair table index, and per-origin ranges (`offsets`, `counts`).
- `border-raycast-tpays` (REQ-GEN-012): precomputes contour edges into flat tables and, for each city/azimuth sample, intersects the great-circle ray plane with edges, keeps the nearest valid forward-side intersection as an angle in radians, and returns `+Infinity` when no valid hit exists. Optional per-city contour restriction is supported; output is city-major `cityCount * azimuthSampleCount`.
- Each generator lives in its own folder `src/compute/generators/<generator-id>/`; shared city-matrix readers live under `src/compute/`.

## 6. Runtime architecture and orchestration

### 6.1 Orchestrator role

The orchestrator is the core scheduler. It owns:

- manifest loading and validation;
- dependency DAG construction;
- dirty-state propagation;
- coalesced replay planning;
- generator execution order;
- atomic publication of updated outputs;
- runtime status/error publication.

### 6.2 Orchestrator model (normative)

The orchestrator is created for one selected compute profile (`webgpu` or `webgl2`). A profile change requires creating a new orchestrator instance and rebuilding profile-specific resources.

```mermaid
flowchart TD
  A[Event\nDataset / Model / Scene / Query / UI] --> B[Validate request\nUpdate pending state]
  B --> C{Event class}
  C -->|Dataset load/replace| D[Mark dataset subgraph dirty\nInvalidate old dataset resources after validation]
  C -->|Model or scene parameter| E[Mark dependent nodes dirty\nCoalesce for 10 frames]
  C -->|Query/filter/search| F[Query worker debounce 250 ms\nLatest request wins]
  C -->|View-only interaction| G[No scientific replay\nSelection/focus/visibility/camera]
  D --> H[DAG planner]
  E --> H
  H --> I[Compute minimal dirty subgraph\nTopological order]
  I --> J[Execute generators by manifest contract\nProfile-specific implementation]
  J --> K[Validate outputs\nMetrics/test checks by mode]
  K --> L[Atomic publication of updated outputs\nand published state]
  L --> M[Scene adapters and UI read published state]
  F --> N[Publish query result]
  N --> M
```

Data exchange rule (normative): generator inputs/outputs are declared in manifests and resolved by the orchestrator as named resources. A resource may reside in CPU memory, in GPU memory (buffers/textures/storage), or both depending on profile, scope, and lifecycle. Generators exchange data through these declared resource handles/references managed by the orchestrator, not through ad-hoc global state. The orchestrator is responsible for bindings, resource transitions/barriers, and making outputs available to downstream generators.

### 6.3 Dirty data and replay rules

- Every mutable model/scene/dataset input has a clean/dirty state.
- A change marks dependent outputs dirty through the DAG.
- A generator with multiple dirty inputs is replayed once with the latest stabilized values.
- Independent generators may run in parallel when dependencies and resource ownership allow it.
- A replay publishes only when all required outputs for that replay are valid.

### 6.4 Coalescing and timing

- Model/scene parameter changes are coalesced for **10 frames**. The latest value wins.
- **Single in-flight replay**: at most one GPU replay is submitted at a time (`onSubmittedWorkDone` / `fenceSync`). While a replay is in flight, new dirty changes continue to coalesce over the 10-frame window and wait for the active replay to complete before submitting the next one.
- Query/search/filter requests run in a separate worker with **250 ms debounce**; only the latest request may publish.
- Target responsiveness: **< 100 ms** from a user change (dirty input) to a coherent updated display when the workload/profile allows; this is a performance budget tracked by benchmarks.

### 6.5 Atomic publication (no snapshot copy)

The runtime does not create a heavy memory snapshot copy for UI consistency. Instead:

- generators write new outputs (or reserved buffers) according to ownership rules;
- the orchestrator switches published references atomically after successful completion;
- UI/adapters read only published references;
- previous published outputs remain valid until replacement.

This guarantees coherent reads without duplicating the full state.

### 6.6 Dataset replacement and failure behavior

- During new dataset validation, previous published data remains visible.
- After structural validation succeeds, previous scene primitives are removed and previous dataset resources are released.
- On post-validation preparation failure, no partial new scene is published; the app enters an explicit error state.
- No rollback to old dataset after structural validation has passed.

## 7. Generator system and manifest requirements

### 7.1 Generator definition

A generator is a pure-contract processing unit (CPU, WebGPU, or WebGL2 implementation) declared by a manifest. The orchestrator schedules generators; generators do not own global app state.

Generator lifecycle is `init(context)`, `run()`, `dispose()`. `init(context)` receives orchestrator-provided bindings/resources for the active profile; `run()` and `dispose()` take no parameters and use prepared local state / bound resources.

### 7.2 Manifest elements (required in general)

The detailed specification defines the full schema and lifecycle. The generator lifecycle is parameterless (`init()`, `run()`, `dispose()`). Every generator manifest must declare at least:

- generator identity (`id`, version/kind, owner module);
- inputs (name, format/type, source, scope, storage location: CPU `preparedData` or GPU resource/binding, required/optional);
- outputs (name, format/type, scope, lifetime, storage location, buffer access point, publishability);
- **bidirectional cross-check**: outputs of producer `N` and inputs of consumer `N+1` intentionally duplicate format/storage declarations so `init` validates chain consistency in both directions and rejects mismatches;
- **radio-group discriminant (`variantGroup`, `REQ-ORCH-013`)**: when two or more generators produce the same output resource (e.g. `cone-intersections-o7` and `cone-intersections-exhaustive` both producing `tConesMeters`), each declares `"variantGroup": { "group", "discriminant", "label", "default?" }`. Exactly one generator is active per group at any time (never empty), selectable at runtime via `selectVariant(group, generatorId)`. During dirty-subgraph replay, non-selected ("paused") generators are skipped **unless** they also produce a secondary non-discriminated output required by an active node in the dirty subgraph (in which case they execute for that secondary output without overwriting the discriminated resource);

```mermaid
flowchart LR
  subgraph Group["variantGroup (radio-group, always 1 active)"]
    A["Active Variant (e.g. cone-intersections-o7)"]
    P["Paused Variant (e.g. cone-intersections-exhaustive)"]
  end
  R["Discriminated Resource (tConesMeters)"]
  S["Secondary Non-Discriminated Output"]
  D["Downstream Active Consumer"]

  A -->|"Always replayed on dirty"| R --> D
  P -.->|"Skipped during dirty replay"| R
  P -->|"Replayed only if needed by active consumer"| S --> D
```
- technical binding manifest (binding order and layout/format shared between TypeScript and shaders);
- data scope (`dataset`, `topology`, `on-demand`, `ephemeral`);
- size policy (fixed max / dynamic / derived) and allocation owner;
- numeric precision/units and tolerance class;
- invalidation/replay triggers;
- validation rules (shape/count/range/index consistency);
- test/debug hooks (readback-capable outputs, metrics/timing labels).

The manifest does not declare runtime profile selection. Each generator provides implementations for the supported execution paths required by the project (`webgpu` and `webgl2`, plus CPU/TS oracle where relevant). The orchestrator selects the active profile at creation time; changing profile creates a new orchestrator.

### 7.3 Contract rule (profile-specific implementation)

For each generator:

- the manifest contract is identical across profiles;
- the implementation path may differ by profile to exploit WebGPU/WebGL2 capabilities (and CPU/TS for oracle/test paths where defined);
- outputs must be semantically equivalent within documented tolerances and deterministic tie-break rules.

The same applies to O7 cone-intersection optimization: exhaustive and O7 are distinct generators sharing the same contract.

### 7.4 Generator catalog (high-level)

The detailed spec defines complete contracts for all generators. The expected catalog includes (names may be refined, contracts must remain traceable):

- dataset/preparation: CSV analysis, prepared-data normalization, enrichment indexing/query support structures;
- static geo: contour n-vectors, city-contour index, country tessellation, static city basis matrices, `time-space-anamorphosis` (`REQ-GEN-028`, ETG-preserving MDS displacement + directional slope coupling);
- neighborhood: cone-length + KNN/spiral base, KNN topology regrouping;
- annual transport: speed/alpha tables, edge transport atlas/active ranges;
- cones: cone topology, raw cones (`road-only` base cones), cone intersections (`exhaustive` and `o7`), `cone-geometry` (ECEF + UVs), `cone-seam-stitch` (`REQ-GEN-026`, 3D triple-junction seam stitching), `cone-projection` (projected vertices);
- curves: curve base controls, curve height precompute, curve topology, `curve-geometry` (ECEF), `terrestrial-arcs` (`REQ-GEN-025`, V-shaped broken arches for active terrestrial modes faster than `Road`), `terrestrial-corridor-surface` (`REQ-GEN-027`, volumetric corridor meshes onto `road-only` cones for `smooth`/`ogive`/`angular`/`far-cone` profiles), `curve-projection` (projected vertices with configurable `curvePointsPerCurve` `6..64` and `arcThickness` `1..20` at `100 m` radius step + `coneFacetCount / 3` tube segments + endpoint spheres);
- countries: border ray cast (`tPays` at `N=360`), `country-extrusion`, `country-projection`.

### 7.5 Generator package layout (target structure)

Every generator is a self-contained folder under `src/compute/generators/<generator-id>/`. The folder contains the manifest that declares the generator capabilities and all implementation material for that generator (shared/CPU code, WebGPU/WebGL2 code, and shaders). All generator lots create this folder layout directly; flat generator files are not part of the target architecture.

Required layout:

```text
src/compute/generators/<generator-id>/
  manifest.json          # capability manifest (JSON)
  index.ts               # uniform entry point: exports manifest + lifecycle factory
  generator.ts           # optional shared/CPU implementation code
  shaders/
    webgpu.wgsl          # WebGPU compute shader (kind gpu/hybrid)
    webgl2.vert          # WebGL2 transform-feedback vertex shader (when needed)
    webgl2.frag          # WebGL2 render-to-texture fragment shader (when needed)
  README.md              # optional notes: formulas, units, tolerances, debug hooks
```

Rules:

- The manifest file is the single source of truth for capabilities: `id`, inputs, outputs, dependencies, bindings, scopes, size policy, numeric precision/units/tolerances, triggers, validation, and debug hooks. Implementation code must not use undeclared inputs or produce undeclared outputs.
- `index.ts` is the same entry point in every generator folder. It exports the manifest and a factory that creates a `Generator` (`init(context)`, `run()`, `dispose()`). The manifest does not declare runtime profile selection; generator code selects its path from `context.profile` and the injected `gpuFramework` service.
- Shaders live in the generator folder and are loaded only by generator code through `gpuFramework`. Renderer adapters never contain or load scientific shaders.
- Shared helpers live in shared modules (`src/compute/`, `src/geometry/`, and later shared GPU utilities), not copies inside each generator folder.
- Each folder has exactly one `manifest.json` file. Missing or invalid `manifest.json` is an error.
- Manifest parsing and schema validation (detailed spec section 9.3) report folder, file, and field on failure and reject the session with `MANIFEST_INVALID`.
- `ownerModule` points to the folder entry point (`src/compute/generators/<id>/index.ts`).
- Generated data, caches, and temporary shader files never belong inside a generator folder.

### 7.6 Manifest discovery and generator init at ShrivelingCore creation

When `ShrivelingCore` (the core session) is instantiated, before any dataset load or replay:

1. The core discovers generator folders according to `mode`:
   - in `production`: all manifests under the compute generator root; verifies that the DAG is a complete **source-to-sink** pipeline consuming all dataset inputs and producing vertices, indices, and UVs for countries, cones, and curves;
   - in `test` / `debug`: an explicit generator list (from `generators/` or relative URLs); when more than two generators are listed, verifies that no generator is isolated from the subgraph.
2. The core parses and validates every manifest (including bidirectional producer/consumer format/storage checks and `variantGroup` radio-group compatibility) and builds the dependency DAG. Duplicate non-grouped resource producers, incompatible `variantGroup` contracts, missing dependencies, type/storage mismatches, and cycles fail creation with `MANIFEST_INVALID` and no partial session.
3. The named resource registry is initialized from declared outputs and inputs, the 3D scene is reset (existing objects removed, lights created), and shared textures (curves, countries, cones) are prepared.
4. Each generator is instantiated from its folder entry point.
5. `init(context)` is called for every generator in deterministic DAG topological order. Discovery order (lexicographic generator ID) is the tie-break between independent generators. `init(context)` prepares shared context: manifest bindings, resolved resource handles, `gpuFramework`, shader/program setup, `mode`, and `logger` (in `debug` mode, defaulting to `console.log`). `init(context)` must not compute or publish outputs and must not call `run()`.
6. Creation succeeds only after every `init(context)` returns successfully. If one `init(context)` fails, generators already initialized are disposed in reverse order and creation fails with an explicit error.

`run()` executes later, only during replay on the minimal dirty subgraph. `dispose()` is called in reverse initialization order on session disposal.

```mermaid
sequenceDiagram
  participant Core as ShrivelingCore
  participant Loader as Manifest loader
  participant Orch as Orchestrator
  Core->>Loader: discover generator folders and read manifests
  Loader-->>Core: validated manifests (JSON)
  Core->>Orch: build and validate DAG
  loop DAG topological order
    Core->>Core: instantiate + init(context)
  end
  Note over Core: init failure disposes initialized generators in reverse order
  Core->>Orch: ready for dataset load and replay
```

## 8. GPU/runtime contract

### 8.1 Profiles and execution

- Supported runtime profiles: `webgpu` and `webgl2`.
- The active profile is selected when the orchestrator is created. Changing profile requires creating a new orchestrator.
- CPU implementations are test/oracle references (and tooling support where justified), not production render paths.
- A generator may use CPU precompute/upload when it is cheaper and contract-preserving (especially small one-time `O(E)` work), but production rendering data still flows through published runtime resources/buffers.
- Generators may keep intermediate resources in GPU memory when this avoids unnecessary transfers and preserves the contract; resource location/lifetime is declared by manifests and managed by the orchestrator.

### 8.2 gpuFramework service (shared profile runtime)

Each active orchestrator owns a `gpuFramework` service for its selected profile. `gpuFramework` is a core runtime service (not a generator) responsible for:

- GPU context/device lifecycle and capability/limit validation;
- compile and cache shaders/programs/pipelines (returning a launch handle from binding manifests; `BindGroup`s / VAOs and uniform buffers are pre-allocated at `init()`/`loadDataset()` so `run()` performs zero JS/GPU allocations during animations);
- GPU resource allocation/binding/upload helpers according to manifest-declared resources (enforcing contiguous `city-major` ray indexing `ray = cityIndex * N + azimuthIndex` with 64-thread workgroups for coalesced memory access);
- dispatch/submit/synchronization for generator execution;
- timing/metrics hooks (returning processing time **excluding readback** in `test` mode) and `test`/`debug` readback only (`debug` mode also emits step-by-step logs via the configured `logger`).

Generators do not create ad-hoc global GPU contexts. They receive manifest-bound resources and use the orchestrator-provided `gpuFramework` service through `init(context)`-prepared local state.

### 8.3 No readback in production

- Production mode: no GPU-to-CPU readback for geometry/data needed by rendering.
- Test/debug modes: readback is allowed for parity, diagnostics, and benchmarks.

#### 8.3.1 GPU-island chaining and boundary readback

- During dirty-subgraph replay, `gpuFramework` and `executeReplaySubgraph` partition the topologically ordered dirty generators into contiguous **GPU islands** (`gpu` or GPU-capable `hybrid` nodes) separated by `cpu` nodes.
- Within a contiguous GPU island, generators share a single `GPUCommandEncoder` (WebGPU) / FBO chain (WebGL2) and keep intermediate resources GPU-resident via `gpuFramework` without intermediate CPU readback or re-upload.
- CPU readback occurs only at **GPU-to-CPU boundaries** (when a downstream `cpu` consumer or a published CPU/export sink requires the array, or in `test`/`debug` parity mode).

### 8.4 Zero-copy (best effort, validated)

Zero-copy GPU buffer sharing with Babylon.js/Three.js is a target and must be tested per engine/profile. It is imposed only where validated. If not validated, a documented fallback path is allowed, but:

- the contract remains identical;
- no hidden scientific recomputation is introduced in adapters;
- the fallback cost is measured and documented.

### 8.5 Buffer ownership and lifetime

- The runtime owns GPU buffers/resources.
- Scene adapters receive handles/references and metadata; they do not own scientific buffer lifetimes.
- Dataset-specific resources are released on dataset replacement.
- Ephemeral resources are released as soon as all consumers complete.
- Double buffering is optional and profile/budget-dependent; when used, publication switches references atomically.

## 9. Memory and replay policy

### 9.1 Memory priorities

Memory stability is a primary constraint. The runtime keeps:

- compact prepared dataset invariants needed for replay;
- city index/matrix/lookups needed by selection/inspection and compute;
- topology buffers needed for current configuration;
- currently displayed annual payload (and minimal transient buffers for in-flight recompute);
- currently published geometry buffers.

The runtime does not require retaining annual payloads for all years.

### 9.2 Replay matrix (minimum)

| Change | Minimal replay |
|---|---|
| New dataset | validation + full dataset/static/topology/on-demand rebuild |
| Year | annual payload + cones/curves dependent stages |
| Projection params / blend | `cone-projection`, `curve-projection`, `country-projection` only (ECEF geometry, UVs, topology unchanged) |
| Cone restriction mode | `cone-geometry` → `cone-projection` |
| `kSelectedNeighbor` / attenuation | cone intersection → `cone-geometry` → `cone-projection` |
| `coneSectorCount` | KNN regrouping → cone-dependent stages (`cone-geometry` → `cone-projection`) |
| `azimuthSampleCount` (valid divisor of 360) | `cone-topology` + cone-dependent stages (`tPays` at `N=360` is **not** replayed) |
| Curve point/radius parameters | curve topology/geometry stages as required |
| Country extrusion/opacity/visibility | country geometry or view-only update depending on parameter |
| Visibility, colors, labels, camera, selection, hover | view-only (no scientific replay) |

The detailed spec refines this matrix per generator and per manifest trigger.

## 10. Interaction and UI behavior (functional contract)

### 10.1 Session states

The UI must expose at least these states:

- no dataset loaded;
- loading/validating/preparing;
- dataset ready;
- replay/recompute in progress (previous valid scene remains visible);
- explicit error state.

### 10.2 Loading UX

- User explicitly selects dataset and compute profile (`webgpu`/`webgl2`).
- Loading is user-triggered (no implicit autoload required).
- Progress/phase feedback is shown (parse/validate/prepare/boundaries/GPU setup/publish).
- Diagnostics are grouped by source file and severity.
- A structural error report includes file, line, column, and value.

### 10.3 Visualization controls

The UI layout organizes controls around the full-bleed 3D canvas:

- **Left collapsible icon-rail drawer**: dormant icon column expanding on hover to show labels and opening the corresponding panel on click (*General* open by default on startup):
  - *General*: dataset selection/load, compute profile (`webgpu` / `webgl2`), `.txt` validation report download, Blender-scaled `.obj` / `.glb` (`1 / 6371000`) geometry export, high-resolution `.png` export (`1x` / `2x` / `4x`, optional HUD overlays and `CC-BY — Software: F. Abdou | Data: A. L'Hostis` attribution), and reproducible `.json` article presets (controls, HUD state, exact camera snapshot).
  - *Cones & Borders*: `useConeTexture`, `coneColor`, `coneOpacity` (`0.2..1.0`, default `1.0`, automatically discarding cone fragments occluded under active saddles when `coneOpacity < 1` and `coneShapeMode == "deformed"`), `useSaddleTexture`, `saddleColor`, `coneShapeMode` (`road-only`, `deformed`, `fastest-terrestrial`), `corridorProfileMode` (`ogive`, `smooth`, `angular`, `far-cone`), `saddleWidthKm`, `kSelectedNeighbor` (default `36`), `coneFacetCount` (`12..360`, default `180`), `coneSectorCount` (factors of `36`, default `36`), `coneRestrictionMode` (`raw`, `cones-only`, `countries-only`, `countries-and-cones`), `countryExtrusion` (`0..90% R`), `zCoeff` (inactive in `globe` projection), `anamorphosisPercent` (`0..100%`, default `0%`), and *Navigation & Light* (`autoFitScreen`, `lightAmbient`, `lightIntensity`, `lightAzimuthDeg`, `focusCity`).
  - *Layers & Arcs*: `SMax`, `SRoad`, bold **`SpeedRatio: x <ratio>`**, `curvePointsPerCurve` (`6..64`, default `24`), per-mode `modeColors` and `modeCurveShapes` (`smooth`, `broken`, `ignore` with tooltip `"ignore this transport mode in the geographical time-space model"`), `showTerrestrialArcs`, `arcThickness` (`1..50`, default `1`, `100 m` radius step with `coneFacetCount / 3` cylinder facets and matching endpoint spheres), `cameraMode` (`orthographic` default vs `perspective`), layer visibility (`countries` default `false`, `cones`, `curves`, `cities`, `labels`), and HUD toggles.
  - *Cities*: search/filter, city inspection, explicit camera focus, and visual **2D Cross-Section** picker (click two cities directly on the 3D scene to display their cone slopes, intersection depth, and active terrestrial link in a draggable/resizable SVG profile).
- **Top full-width year bar**: bounded to `[firstYear, lastYear]` (excluding sentinel year `0`), with `requestAnimationFrame` Play/Pause smooth fractional-year interpolation (`1x`, `2x`, `5x` years/s) and continuous slider scrubbing (`step = 0.1`).
- **Right transparent vertical projection bar**: `0%` (top) to `100%` (bottom) blend between `start` and `end` projections, strictly preserving user camera angle and zoom across blend changes (`preserveOrientation`), with barycenter orbit target.
- **Floating HUD tools**:
  - `YearBadge`: semi-transparent, draggable, proportionally resizable (`⤡`) floating current-year card for articles and animations;
  - `AngleProtractor`: draggable/rotatable protractor displaying `alpha` and speed ratio;
  - `TimeSpaceScale`: zoom-reactive temporal scale (hours/minutes computed from `SMax`), draggable, proportionally resizable (`⤡`), and extensible in duration range via `−` / `+` buttons (`scaleMultiplier`);
  - `ArcsLegend`: semi-transparent draggable legend showing active mode segments ordered from fastest to slowest, names, and speeds.

Changing visibility, colors, lighting, camera mode, or selection does not trigger scientific recompute.

### 10.4 Selection, search, inspection

- Hover shows compact city info (name/country/code) without camera movement.
- Click selects a city and opens inspection panel; camera moves only on explicit user action.
- Search/filter runs in a separate query worker (250 ms debounce, latest wins).
- Inspection data comes from compact prepared data/query indexes and published annual outputs, not renderer internals.
- Selection persists across year/projection/view changes and updates displayed values accordingly.

### 10.5 Data displayed on demand

The inspection/query UI must be able to display, for a selected city and current year:

- identity and coordinates;
- country/administrative context;
- enrichment fields;
- active transport edges and destinations;
- azimuth and alpha-related values used by the model;
- diagnostics-relevant metadata when available.

## 11. Quality, testing, and traceability (general)

### 11.1 TDD and traceability

Implementation follows TDD. No lot is complete without implementation, tests, and documentation updates.

The detailed spec defines numbered requirements (`REQ-*`) and a traceability matrix linking requirements to tests and work lots.

### 11.2 Required test categories

- unit tests (math, parsing, normalization, indexing, manifest validation);
- integration tests (dataset load, DAG replay, worker flow, renderer adapters);
- parity tests (CPU oracle vs WebGL2/WebGPU) on deterministic datasets;
- performance/benchmark tests (including 20-city parity and 5000-city performance campaigns);
- browser E2E tests (Playwright) for user-visible flows;
- manual visual regression checklist (non-pixel semantic validation).

### 11.3 O7 validation requirement

`cone-intersections-o7` is accepted only after:

- parity against `cone-intersections-exhaustive` on deterministic cases (including wrap/border/equality/empty-sector/k-limit cases), and
- measured gain on the 5000-city benchmark in WebGPU/WebGL2 (or a documented decision to keep exhaustive per profile).

## 12. Tooling baseline (state of the art, pragmatic)

The project keeps a lightweight, modern browser stack:

- **Keep**: Vite, TypeScript, Vue 3, Babylon.js, Three.js, Vitest, Playwright, Papa Parse, Delaunator.
- **Preferred additions**: Biome (lint/format), Valibot (manifest/config/schema validation), dedicated benchmark harness (JSON output; GPU timing via timestamp queries when available, wall-clock fallback).
- **Do not add now**: generic GPGPU frameworks, heavy reactive orchestration libs, extra 3D engines, WASM rewrite.

Tool choices must remain replaceable behind core interfaces.

## 13. Open points to resolve in the detailed specification

The following must be fully specified (no ambiguity) in the detailed spec before implementation lots that depend on them:

- exact manifest schema and validation errors;
- complete generator catalog with full I/O contracts and numeric tolerances;
- projection list and parameter schemas;
- exact azimuth quantization/packing format (resolved in section 4.4: unsigned 32-bit ascending bits);
- exact curve tube topology and defaults;
- query/filter schema and indexing behavior;
- event model and error model;
- benchmark thresholds and pass/fail criteria per profile;
- zero-copy support matrix per renderer/profile and fallback behavior (implemented in `src/scene/zero-copy.ts`):
  - `babylon` + `webgpu`: zero-copy when sharing `GPUDevice` (`GPUBuffer` with `VERTEX | STORAGE`); fallback to staged transfer otherwise.
  - `babylon` + `webgl2`: zero-copy when sharing `WebGL2RenderingContext`; fallback to staged upload otherwise.
  - `three` + `webgl2`: zero-copy when sharing `WebGL2RenderingContext` (`{ canvas, context: gl }`); fallback to staged upload otherwise.
  - `three` + `webgpu`: zero-copy only with `WebGPURenderer` sharing `GPUDevice`; `THREE.WebGLRenderer` uses documented cross-API staged fallback.

## 14. Agnostic Orchestration & Pipeline / DAG Visualization

- **Agnostic orchestrator execution**: `dataset-pipeline.ts`, `on-demand-pipeline.ts`, `pipeline-cone-stage.ts`, `pipeline-curve-stage.ts`, and `pipeline-anamorphosis-stage.ts` must not hardcode generator IDs (`cone-fast-subclip`, `cone-flat-junction`, `cone-intersections-o7`, etc.) or manual GPU-island boundaries. `CoreOrchestrator` owns generator discovery, `selectVariant()`, `replayNow()`, profile-switch re-initialization (`setProfile()`), and automatic GPU-island planning (`planGpuIslands`), while `shell-state.ts` initializes `activeVariants` empty (`{}`).
- **Pipeline / DAG UI tab (2nd tab)**: Placed immediately after `General` (Dataset) and before `Cones & Borders`, `PipelineDagTab.vue` renders `CoreOrchestrator.getDagSnapshot()` (available even before dataset load via `fetchInitialDagSnapshot`) as an interactive left-to-right diagram (`CSV / GeoJSON` inputs on the left → topologically ordered generator rectangles with data arrows → `Babylon.js / Three.js / Query Worker` sinks on the right), with a full-page toggle and reactive `dagSnapshot` refresh on variant change. Variant-group rectangles use a distinct dashed border and switch the active variant on click; comparison benchmark buttons (`Compare O7 vs Exhaustive`, `Compare Piste A vs Piste B`) are removed from the UI.

```mermaid
flowchart LR
  Inputs["CSV & GeoJSON Inputs"] --> Orch["CoreOrchestrator (DAG + variantGroups + planGpuIslands)"]
  Orch --> Sinks["Three.js / Babylon.js / Query Worker"]
  UI["Pipeline / DAG Tab (2nd)"] -->|"selectVariant() on box click"| Orch
  Orch -->|"getDagSnapshot()"| UI
```
