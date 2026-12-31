# Visual Guide to All 30 Compute Generators

> **Audience**: Developers with **zero prior knowledge** of the codebase, spherical geometry, or GPGPU.
>
> **How to use this document**: Each generator has a **self-contained section** (Goal, Why it exists, Visual diagram, Inputs/Outputs, Formula/Algorithm, Source & Tests). You can jump directly to any generator and understand its purpose without reading the rest of the file.

---

## 1. Big Picture: How the 30 Generators Fit Together

Shriveling World visualizes **time-space deformation**: cities connected by fast transport (high-speed rail, motorways, airlines) appear closer in travel time than cities connected only by slow roads. Each city emits a **time-cone** downward into the Earth; faster directions have steeper/shallower slopes ($\alpha$), and cones are clipped when they hit neighbor cones or country borders. Non-terrestrial (air) links are drawn as **3D Bézier curves** above the surface.

```mermaid
flowchart LR
  subgraph Dataset["1. Dataset Ingestion (Once per dataset)"]
    D["PreparedDataset + GeoJSON"]
  end
  subgraph Cities["2. Cities, Spatial Neighborhood & Anamorphosis"]
    SCM["static-city-matrices"]
    TSA["time-space-anamorphosis (MDS variant)"]
    TSAA["time-space-anamorphosis-azimuthal (Azimuthal variant)"]
    CLKB["cone-length-knn-base"]
    KTR["knn-topology-regroup"]
    QIR["query-index-runtime"]
  end
  subgraph Countries["3. Countries & Borders"]
    CNV["contour-nvectors"]
    CCI["city-contour-index"]
    BRT["border-raycast-tpays"]
    CT["country-tessellation"]
    CE["country-extrusion"]
    CP["country-projection"]
  end
  subgraph Cones["4. Time-Cones"]
    ETA["edge-transport-atlas"]
    SAT["speed-alpha-table"]
    RC["raw-cones"]
    CIO7["cone-intersections-o7"]
    CIE["cone-intersections-exhaustive (oracle)"]
    CTOP["cone-topology"]
    CG["cone-geometry"]
    CFJ["cone-flat-junction (Piste A)"]
    CFJD["cone-flat-junction-dual-ring (Piste B)"]
    CSS["cone-seam-stitch"]
    CPR["cone-projection"]
  end
  subgraph Curves["5. Air & Terrestrial Network Curves"]
    CBC["curve-base-controls"]
    CHP["curve-height-precompute"]
    CVT["curve-topology"]
    CVG["curve-geometry"]
    TA["terrestrial-arcs"]
    TCS["terrestrial-corridor-surface"]
    CVP["curve-projection"]
  end
  D --> SCM & CNV & ETA & SAT & QIR & TA
  SCM --> TSA & TSAA & CLKB & CCI & BRT & RC & CBC & TA
  TSA & TSAA --> CLKB & RC
  CNV --> CCI & BRT & CT
  CCI --> BRT
  CLKB --> KTR --> CIO7 & CIE
  ETA --> RC & CBC & CHP
  SAT --> RC & CHP
  RC --> CIO7 & CIE & CG
  CIO7 & CIE --> CG
  BRT --> CG
  CT --> CE --> CP
  CTOP --> CG --> CFJ & CFJD --> CSS --> CPR
  CBC --> CHP & CVG
  CHP --> CVG
  CVT --> CVG --> CVP
```

### Coordinate Systems Used Everywhere

![Coordinate Systems: WGS84, ECEF, and Scene Y-Up](assets/coord-systems.svg)

* **Local NED frame at city $C$**: `N` (North tangent), `E` (East tangent), `D` (Down, pointing toward Earth center $-U_C$).

---

## 2. Cities, Matrices & Neighborhood Generators

### 2.1 `static-city-matrices`
* **Kind**: `cpu` | **Triggers**: `dataset`, `earthRadius`
* **Goal**: Build a $4 \times 4$ local-to-world transform matrix (`NED -> ECEF`) for every city so later stages can place cones and rays in 3D without recomputing trigonometry.
* **Visual**:

![Local NED Frame at City C](assets/ned-frame.svg)
* **Inputs**: `cityLonLatRadians` (`Float32Array`, stride 2: `[lon, lat]` in radians).
* **Outputs**: `cityNedToEcef` (`Float64Array`, stride 16 per city, column-major $4 \times 4$).
* **Source & Tests**: [static-city-matrices](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/static-city-matrices/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/static-city-matrices.test.ts)

---

### 2.2 `cone-length-knn-base`
* **Kind**: `hybrid` (CPU + WGSL/WebGL2) | **Triggers**: `dataset`
* **Goal**: Compute the global cone slant length `coneLengthMeters` from the farthest city pair, and build a 36-sector spatial neighbor pool (`knnBasePool`) of up to `neighborLimit = min(cityCount - 1, 100)` nearest neighbors per city.
* **Why 36 sectors + spiral round-robin?**: Picking only raw closest cities could cluster all neighbors in one direction (e.g., all in one dense metropolitan area) and miss a neighbor right behind the city. Dividing the compass into 36 sectors (10° each) and taking 1st-closest per sector, then 2nd-closest, guarantees balanced 360° coverage.
* **Visual**:

![36-sector KNN and spiral round-robin](assets/knn-sectors.svg)
* **Formula**: $\text{coneLengthMeters} = R \cdot \min(0.99,\; 2 \cdot \max_{i,j} \theta_{ij})$ where $\theta_{ij} = \arccos(\text{clamp}(U_i \cdot U_j, -1, 1))$.
* **Inputs**: `cityNedToEcef`.
* **Outputs**: `coneLengthMeters` (`number`), `knnBasePool` (`neighborIndexes`, `neighborDistancesRadians`, `neighborAzimuthBits`, `neighborCounts`).
* **Source & Tests**: [cone-length-knn-base](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-length-knn-base/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/knn-base.test.ts)

---

### 2.3 `knn-topology-regroup`
* **Kind**: `gpu` | **Triggers**: `coneSectorCount`, `dataset`
* **Goal**: Re-bin the fixed 36-sector `knnBasePool` into the user-selected `coneSectorCount` (must be a divisor of 36: `1, 2, 3, 4, 6, 9, 12, 18, 36`) without re-running the $O(C^2)$ all-pairs distance pass.
* **Visual**:

![Re-binning 36 base sectors into K coarse sectors](assets/knn-sectors.svg)
* **Inputs**: `knnBasePool`, `coneSectorCount`.
* **Outputs**: `knnSelectedBySector` (`Int32Array[C * neighborLimit]`, `-1` for empty slots).
* **Source & Tests**: [knn-topology-regroup](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/knn-topology-regroup/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/knn-regroup.test.ts)

---

### 2.4 `query-index-runtime`
* **Kind**: `cpu` | **Triggers**: `dataset`, `year`
* **Goal**: Build a fast search index combining city names/codes, optional enrichment attributes, and active transport edge counts for the selected year, queried asynchronously from a Web Worker (`250 ms` debounce).
* **Inputs**: `preparedData`, `enrichmentIndex`, `year`.
* **Outputs**: `queryIndex` (searchable city records with `activeEdgeCount` and enrichment fields).
* **Source & Tests**: [query-index-runtime](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/query-index-runtime/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/integration/query-worker.test.ts)

---

## 3. Country & Border Generators

### 3.1 `contour-nvectors`
* **Kind**: `cpu` | **Triggers**: `dataset`, `maxSegmentRad`
* **Goal**: Parse GeoJSON `Polygon` / `MultiPolygon` rings, subdivide long segments along great circles (`maxSegmentRad`), and pack unit ECEF n-vectors plus bounding cap metadata.
* **Visual**:
```text
  GeoJSON ring (lon/lat deg) ---> Great-circle slerp densification ---> Unit ECEF n-vectors [x, y, z, contourIdx]
```
* **Inputs**: `geojsonContours`, `maxSegmentRad`.
* **Outputs**: `contourNVectors` (`contourPoints` stride 4, `contourMeta` with `offset`, `size`, `capCenter`, `capCosRadius`, `holeRings`).
* **Source & Tests**: [contour-nvectors](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/contour-nvectors/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/contour-nvectors.test.ts)

---

### 3.2 `city-contour-index`
* **Kind**: `cpu` | **Triggers**: `dataset`
* **Goal**: Find which country/landmass polygon contains each city so `border-raycast-tpays` only tests rays against that city's own contour.
* **Algorithm**: Spherical bounding-cap prefilter (`dot(cityUnit, capCenter) >= capCosRadius`) followed by exact 2D tangent-plane point-in-polygon test.
* **Inputs**: `cityLonLatRadians`, `contourNVectors`.
* **Outputs**: `cityContourIndex` (`Int32Array[C]`, `-1` if outside all polygons).
* **Source & Tests**: [city-contour-index](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/city-contour-index/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/city-contour-index.test.ts)

---

### 3.3 `border-raycast-tpays`
* **Kind**: `gpu` (WGSL + WebGL2 + CPU oracle) | **Triggers**: `dataset`, `maxSegmentRad`
* **Goal**: For every city and every 1° azimuth (`N = 360`), find the angular distance $t_{\text{pays}}$ (in radians) from the city to its containing country border.
* **Visual**:

![Great-circle border raycast t_pays](assets/border-raycast.svg)
* **Inputs**: `cityNedToEcef`, `cityContourIndex`, `contourNVectors`.
* **Outputs**: `tPaysRadians` (`Float32Array[C * 360]`, `+Infinity` if no forward hit).
* **Source & Tests**: [border-raycast-tpays](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/border-raycast-tpays/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/tpays.test.ts)

---

### 3.4 `country-tessellation`
* **Kind**: `cpu` | **Triggers**: `dataset`, `countryInteriorPointSpacing`
* **Goal**: Fill country polygons with interior points using a spherical **Fibonacci lattice** and triangulate them with `Delaunator` (excluding triangles inside holes or outside exterior rings), computing equirectangular UVs once.
* **Why interior points?**: Without interior points, a large flat triangle spanning a continent would cut *through* the curved Earth sphere in globe mode instead of following the curvature.
* **Visual**:

![Fibonacci lattice interior points and country extrusion](assets/country-tessellation.svg)
* **Inputs**: `contourNVectors`, `spacingRadians`.
* **Outputs**: `countryMeshTopology` (`vertices` unit ECEF `Float64Array`, `indices` `Uint32Array`, `uvs` `Float32Array`).
* **Source & Tests**: [country-tessellation](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/country-tessellation/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/country-tessellation.test.ts)

---

### 3.5 `country-extrusion`
* **Kind**: `gpu` (WGSL + WebGL2 + CPU oracle) | **Triggers**: `dataset`, `countryInteriorPointSpacing`, `extrusion`
* **Goal**: Apply the extrusion height (`extrusion` meters) to vertices marked `isExtruded > 0.5`, producing `[lonRad, latRad, heightMeters, isExtruded]`. In the interactive viewer, the top surface stays at $h = 0$ and the bottom skirt extrudes inward ($h = -\text{extrusion}$) toward Earth center.
* **Inputs**: `countryMeshTopology` / `countryInputVertices`, `extrusion`.
* **Outputs**: `countryExtrudedLonLat` (`Float32Array`, stride 4).
* **Source & Tests**: [country-extrusion](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/country-extrusion/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/countries.test.ts)

---

### 3.6 `country-projection`
* **Kind**: `gpu` (WGSL + WebGL2 + CPU oracle; also executed directly in the Three.js / Babylon.js vertex shader) | **Triggers**: `dataset`, `countryInteriorPointSpacing`, `extrusion`, `projection`
* **Goal**: Project `[lonRad, latRad, heightMeters]` through the active `start` and `end` projections (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`, `vanDerGrinten`, `conicEquidistant`) and blend with `mix(start, end, percent / 100)`.
* **Note**: In `globe` mode, `zCoeff` is **not** applied so country/cone geometry remains exact.
* **Inputs**: `countryExtrudedLonLat`, `projectionParams`.
* **Outputs**: `countryVertices` (`Float32Array`, stride 3 in meters).
* **Source & Tests**: [country-projection](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/country-projection/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/geometry/projections.test.ts)

---

## 4. Transport & Time-Cone Generators

### 4.1 `edge-transport-atlas`
* **Kind**: `cpu` | **Triggers**: `dataset`
* **Goal**: Separate transport edges into **terrestrial** links (which shape city cones) and **non-terrestrial / air** links (which become 3D curves), compute each edge's azimuth in the origin city's NED frame, and pack CSR ranges per city.
* **Inputs**: `preparedData`, `cityNedToEcef`.
* **Outputs**: `edgeAtlasStatic`, `edgeRangesByCity` (`[offset, count]` per city), `curveEdgesStatic` (origin, dest, mode, years, great-circle angle $\theta$).
* **Source & Tests**: [edge-transport-atlas](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/edge-transport-atlas/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/edge-atlas.test.ts)

---

### 4.2 `speed-alpha-table`
* **Kind**: `cpu` | **Triggers**: `dataset`
* **Goal**: Precompute for every year in the dataset: `Vmax` (fastest active mode speed), `Vroad` (baseline road speed), per-mode speeds in `m/s` (clamping active terrestrial modes up to `Vroad`), and the cone elevation angle $\alpha$ per mode.
* **Formula**:
  $$\alpha = \arctan\!\left(\sqrt{\max\!\left(0,\; \left(\frac{V_{\max}}{v_{\text{mode}}}\right)^2 - 1\right)}\right)$$
  * Faster mode ($v_{\text{mode}} \to V_{\max}$) $\implies \alpha \to 0^\circ$ (flat, wide reach).
  * Slower mode ($v_{\text{mode}} \ll V_{\max}$) $\implies \alpha \to 90^\circ$ (steep, narrow cone).
* **Inputs**: `preparedData` (`modes`, `speedSeries`, `yearSpan`).
* **Outputs**: `annualGlobals` (`[Vmax, Vroad, roadAlpha, 0]` per year), `modeSpeedMps`, `modeAlpha` (`-1` when inactive).
* **Source & Tests**: [speed-alpha-table](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/speed-alpha-table/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/speed-alpha-table.test.ts)

---

### 4.3 `raw-cones`
* **Kind**: `gpu` | **Triggers**: `year`, `attenuationRadians`, `coneAngularPrecision`, `coneShapeMode`, `dataset`
* **Goal**: For each city and each azimuth ray $r \in [0, N)$, scan active terrestrial edges in the city's CSR slice, interpolate $\alpha(\theta)$ toward `roadAlpha` using `smoothstep` within `attenuationRadians`, and emit the unclipped cone rim point in ECEF. When `coneShapeMode === "road-only"`, every ray uses uniform `roadAlpha` (simple undeformed cones).
* **Visual**:

![Raw time-cone slope angle alpha](assets/cone-alpha-o7.svg)
* **Inputs**: `cityNedToEcef`, `annualGlobals`, `modeAlpha`, `edgeAtlasStatic`, `edgeRangesByCity`, `coneLengthMeters`.
* **Outputs**: `rawConeRimEcef` (`Float32Array[C * N * 4]`), `coneAlphaByRay` (`Float32Array[C * N]`).
* **Source & Tests**: [raw-cones](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/raw-cones/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/raw-cones.test.ts)

---

### 4.4 `cone-intersections-o7`
* **Kind**: `gpu` (WGSL + WebGL2 + CPU) | **Triggers**: `rawConeRimEcef`, `kSelectedNeighbor`, `knnSelectedBySector`
* **Goal**: Clip each city's cone rays against its $k$ selected neighbor cones using **O7 2D horizontal-disk `[tEnter, tExit]` azimuth-arc culling** + Möller–Trumbore ray-triangle intersection.
* **Why O7?**: Testing all $N$ facets of all $k$ neighbors is slow. O7 projects the ray onto each neighbor's horizontal disk of radius $L$, computes the entry/exit azimuths $(\phi_A, \phi_B)$ on the neighbor's cone, and tests only the few facets inside that arc — giving exact parity with exhaustive search at high speed.
* **Visual**:

![O7 2D disk azimuth-arc culling](assets/cone-alpha-o7.svg)
* **Inputs**: `cityNedToEcef`, `rawConeRimEcef`, `knnSelectedBySector`, `kSelectedNeighbor`.
* **Outputs**: `tConesMeters` (`Float32Array[C * N]`, minimum hit distance or `1e38` if unclipped).
* **Source & Tests**: [cone-intersections-o7](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-intersections-o7/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-intersections-o7.test.ts)

---

### 4.5 `cone-intersections-exhaustive`
* **Kind**: `gpu` (WGSL + CPU) | **Triggers**: `rawConeRimEcef`, `kSelectedNeighbor`, `knnSelectedBySector`
* **Goal**: Reference **brute-force oracle** that tests every ray against *all* $N$ facets of each selected neighbor cone. Used in parity tests and benchmarks to prove `cone-intersections-o7` matches identically.
* **Inputs / Outputs**: Same as `cone-intersections-o7`.
* **Source & Tests**: [cone-intersections-exhaustive](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-intersections-exhaustive/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-intersections-exhaustive.test.ts)

---

### 4.6 `cone-topology`
* **Kind**: `cpu` | **Triggers**: `coneAngularPrecision`, `dataset`
* **Goal**: Build the static triangle index buffer (`coneIndexBuffer`) and base UVs for all $C$ cones (`N + 1` vertices per city: 1 apex + $N$ rim points, $N$ triangles per city).
* **Inputs**: `cityCount`, `azimuthSampleCount`.
* **Outputs**: `coneIndexBuffer` (`Uint32Array[C * N * 3]`), `coneBaseUv`.
* **Source & Tests**: [cone-topology](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-topology/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-topology.test.ts)

---

### 4.7 `cone-geometry`
* **Kind**: `gpu` | **Triggers**: `year`, `coneRestrictionMode`, `rawConeRimEcef`, `tPaysRadians`
* **Goal**: Combine `tConesMeters` (cone-cone intersection) and `tPaysRadians` (country border angle converted to slant distance via the Law of Sines: $VI = \frac{R \sin(t_{\text{pays}})}{\cos(t_{\text{pays}} - \alpha)}$) according to `coneRestrictionMode` (`raw`, `cones-only`, `countries-only`, `countries-and-cones`), emitting final clipped rim ECEF positions and UVs.
* **Visual (Law of Sines in plane $OVR$)**:

![Law of Sines in plane OVR for VI border intersection](assets/cone-tpays-vi.svg)
* **Inputs**: `cityNedToEcef`, `rawConeRimEcef`, `coneAlphaByRay`, `tConesMeters`, `tPaysRadians`, `coneRestrictionMode`.
* **Outputs**: `coneFinalEcef` (`Float32Array[C * N * 4]`), `coneUvs` (`Float32Array[C * N * 2]`).
* **Source & Tests**: [cone-geometry](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-geometry/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-geometry-projection.test.ts)

---

### 4.7b `cone-seam-stitch`
* **Kind**: `cpu` | **Triggers**: `year`, `coneRestrictionMode`, `coneFacetCount`, `kSelectedNeighbor`
* **Goal**: Eliminate white triangular holes at 3-cone (and 2-cone + border) triple junctions by binary-searching the exact 3D intersection vertex `P*` where adjacent cone rays switch hit targets and splitting the boundary triangle.
* **Inputs**: `cityNedToEcef`, `rawConeRimEcef`, `coneAlphaByRay`, `coneModeIndexByRay`, `coneFinalEcef`, `coneUvs`, `baseIndexBuffer`, `knnSelectedBySector`, `tPaysRadians`, `coneRestrictionMode`.
* **Outputs**: `positionsEcef`, `uvs`, `modeIndexByVertex`, `indexBuffer`.
* **Source & Tests**: [cone-seam-stitch](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-seam-stitch/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-seam-stitch.test.ts)

---

### 4.7c `cone-flat-junction` (`REQ-GEN-030`, Piste A)
* **Kind**: `hybrid` (`variantGroup: "cone-flat-junction"`, default) | **Triggers**: `year`, `coneShapeMode`, `kSelectedNeighbor`
* **Goal**: Create a GTS-preserving V-fold junction between a flat `0°` HST cone and a steep neighbor cone (`alpha > 0`): the steep cone descends at `alpha` to `d/4`, climbs back at `alpha` to altitude `0` at `d/2`, and smoothly fades (`cos^2(dPhi)`) so the exterior cone stays regular toward the border.
* **Inputs**: `cityNedToEcef`, `coneAlphaByRay`, `coneFinalEcef`, `knnSelectedBySector`, `neighborLimit`, `kSelectedNeighbor`.
* **Outputs**: `coneFinalEcef` (valley rims), `junctionPositionsEcef`, `junctionIndices`.
* **Source & Tests**: [cone-flat-junction](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-flat-junction/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-flat-junction.test.ts)

### 4.7d `cone-flat-junction-dual-ring` (`REQ-GEN-031`, Piste B)
* **Kind**: `hybrid` (`variantGroup: "cone-flat-junction"`) | **Triggers**: `year`, `coneShapeMode`, `kSelectedNeighbor`
* **Goal**: Unified 2-ring cone mesh (`apex -> midRing -> outerRim`, `2*N + 1` vertices/city) eliminating separate junction strips while preserving the exact `d/4` valley and `d/2` ridge GTS V-fold toward flat `0°` cones.
* **Inputs**: `cityNedToEcef`, `coneAlphaByRay`, `coneModeIndexByRay`, `coneFinalEcef`, `coneUvs`, `knnSelectedBySector`, `neighborLimit`, `kSelectedNeighbor`.
* **Outputs**: `positionsEcef`, `uvs`, `modeIndexByVertex`, `indexBuffer`.
* **Source & Tests**: [cone-flat-junction-dual-ring](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-flat-junction-dual-ring/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-flat-junction-dual-ring.test.ts)

---

### 4.8 `cone-projection`
* **Kind**: `gpu` (also executed in the Three.js / Babylon.js vertex shader) | **Triggers**: `projection`, `coneFinalEcef`
* **Goal**: Project cone apexes and clipped rim ECEF vertices through the active `start`/`end` projection and blend percentage.
* **Inputs**: `cityNedToEcef`, `coneFinalEcef`, `projection`.
* **Outputs**: `coneVertices` (`Float32Array[C * (N + 1) * 3]`).
* **Source & Tests**: [cone-projection](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/cone-projection/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/cone-geometry-projection.test.ts)

---

## 5. Non-Terrestrial (Air) Curve Generators

### 5.1 `curve-base-controls`
* **Kind**: `cpu` | **Triggers**: `dataset`
* **Goal**: For every non-terrestrial edge $(A, B)$, precompute the 4 unit-sphere cubic Bézier control directions (`A`, `B`, `P`, `Q` at $1/3$ and $2/3$ along the great-circle slerp).
* **Visual**:

![Cubic Bezier arch above Earth sphere](assets/curve-bezier.svg)
* **Inputs**: `curveEdgesStatic`, `cityNedToEcef`.
* **Outputs**: `curveBaseControls` (`Float32Array[E_c * 16]`).
* **Source & Tests**: [curve-base-controls](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/curve-base-controls/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/curves.test.ts)

---

### 5.2 `curve-height-precompute`
* **Kind**: `gpu` (WGSL + WebGL2 + CPU oracle) | **Triggers**: `dataset`
* **Goal**: Precompute the Bézier arch apex height $h$ (in meters) for every `(curveEdge, year)` pair (`-1` when the edge is inactive that year). Faster modes produce lower/flatter arches; slower modes produce higher arches.
* **Formula**: Uses the spherical chord/secant velocity ratio so travel time along the arch matches the mode's speed relative to `Vmax`.
* **Inputs**: `curveEdgesStatic`, `curveBaseControls`, `annualGlobals`, `modeSpeedMps`.
* **Outputs**: `curveHeightByEdgeYear` (`Float32Array[E_c * yearCount]`).
* **Source & Tests**: [curve-height-precompute](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/curve-height-precompute/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/curves.test.ts)

---

### 5.3 `curve-topology`
* **Kind**: `cpu` | **Triggers**: `pointsPerCurve`, `curveRenderMode`, `dataset`
* **Goal**: Precompute cubic Bernstein weights (`b0, b1, b2, b3` per sample $s$) and the maximum-capacity index buffer (`curveIndexBuffer`) for polylines (`2` indices/segment) so year changes only update `drawRange` without reallocating GPU buffers.
* **Inputs**: `maxCurves`, `pointsPerCurve`, `curveRenderMode`.
* **Outputs**: `curveIndexBuffer` (`Uint32Array`), `bernsteinWeights` (`Float32Array[P * 4]`).
* **Source & Tests**: [curve-topology](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/curve-topology/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/curves.test.ts)

---

### 5.4 `curve-geometry`
* **Kind**: `gpu` | **Triggers**: `year`, `pointsPerCurve`, `curveHeightByEdgeYear`
* **Goal**: Compact all active curves ($h \ge 0$) for the selected year and evaluate their cubic Bézier centerlines in ECEF using `curveBaseControls`, `curveHeightByEdgeYear`, and `bernsteinWeights`.
* **Inputs**: `curveBaseControls`, `curveHeightByEdgeYear`, `bernsteinWeights`, `yearIndex`.
* **Outputs**: `curveCenterlineEcef` (`Float32Array[activeCurveCount * P * 4]`), `activeCurveCount`.
* **Source & Tests**: [curve-geometry](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/curve-geometry/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/curves.test.ts)

---

### 5.5 `curve-projection`
* **Kind**: `gpu` (also executed in the Three.js / Babylon.js vertex shader) | **Triggers**: `projection`, `curveRenderMode`, `curveTubeRadius`, `curveCenterlineEcef`
* **Goal**: Project active curve centerline samples through the active `start`/`end` projection and blend percentage into scene meters.
* **Inputs**: `curveCenterlineEcef`, `activeCurveCount`, `projection`.
* **Outputs**: `curveVertices` (`Float32Array`).
* **Source & Tests**: [curve-projection](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/curve-projection/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/geometry/projections.test.ts)

---

### 5.6 `terrestrial-arcs`
* **Kind**: `cpu` | **Triggers**: `year`, `showTerrestrialArcs`, `pointsPerCurve`, `dataset`
* **Goal**: Build deduplicated V-shaped broken arches (*arcs brisés*) in ECEF for active terrestrial transport edges faster than `Road` (e.g. `Expressway`, `Train`, `HST`), depressing the midpoint to `R - 0.5 * R * theta * tan(alpha)` when `modeAlpha` is provided (or `R + 4000 m` fallback) so they appear cleanly above simple `road-only` cones and as solid cylinders when `arcThickness > 1`.
* **Inputs**: `cityNedToEcef`, `edgeOriginIndexes`, `edgeDestIndexes`, `edgeModeDenseIndexes`, `edgeYearBegins`, `edgeYearEnds`, `modeTerrestrialFlags`, `roadDenseIndex`, `year`, `pointsPerCurve`, optional `modeAlpha`, `modeCount`, `yearIndex`.
* **Outputs**: `terrestrialArcCenterlineEcef` (`Float32Array[activeTerrestrialArcCount * P * 4]`), `terrestrialArcModeDenseIndexes` (`Uint32Array[activeTerrestrialArcCount]`), `activeTerrestrialArcCount`.
* **Source & Tests**: [terrestrial-arcs](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/terrestrial-arcs/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/terrestrial-arcs.test.ts)

---

### 5.7 `terrestrial-corridor-surface`
* **Kind**: `cpu` | **Triggers**: `year`, `coneShapeMode`, `corridorProfileMode`, `showTerrestrialArcs`
* **Goal**: When `coneShapeMode === "deformed"`, keep base cones `road-only` of uniform color and build a volumetric surface structure descending from each active terrestrial broken arch onto the underlying cone surface in each transport mode's color, supporting 4 cross-section profiles (`smooth`, `ogive`, `angular`, `far-cone`), 2-segment V-adhesion at city nodes, and cone-intersection clamping.

![Saddle profiles and city-node cone adhesion](assets/saddle-profiles.svg)

* **Inputs**: `activeTerrestrialArcCount`, `pointsPerCurve`, `terrestrialArcCenterlineEcef`, `terrestrialArcModeDenseIndexes`, `cityNedToEcef`, `roadAlpha`, `profileMode`.
* **Outputs**: `positionsEcef`, `modeIndexByVertex`, `indexBuffer` (plus `computeConeSaddleOcclusionMask` for transparent cones).
* **Source & Tests**: [terrestrial-corridor-surface](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/terrestrial-corridor-surface/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/terrestrial-corridor-surface.test.ts)

---

### 5.8 `time-space-anamorphosis` (`REQ-GEN-028`)
* **Kind**: `cpu` (`variantGroup: "anamorphosis"`, default) | **Triggers**: `year`, `anamorphosisPercent` (`0..100%`)
* **Goal**: Couple horizontal MDS cartogram displacement with vertical cone slopes while preserving the **Geographical Time-Space (ETG)** invariant (`L_3D ∝ T`):
  - Cities connected to `SMax` remain **pinned** (`0` displacement, `100%` Shriveling).
  - Unpinned cities undergo damped spherical MDS toward their ETG travel-time distances `d*_ij = d_geo(i,j) * (Vmax / V_m)`, blended by `anamorphosisPercent / 100`.
  - Directional cone slopes are recomputed via `cos(alpha'_ij) = clamp((d'_ij / d_ij) * cos(alpha_ij), cos(89.8°), 1)` so stretched directions produce flatter, directionally deformed cones.

![ETG Anamorphosis Variants: Global MDS vs City-Centered Azimuthal](assets/anamorphosis-mds-azimuthal.svg)

* **Inputs**: `cityNedToEcef`, `edgeAtlas`, `speedAlphaTable`, `year`, `anamorphosisPercent`.
* **Outputs**: `deformedCityNedToEcef`, `pinnedMask`, `cityDisplacementMeters`, `cityEffectiveAlphaByAzimuth`.
* **Source & Tests**: [time-space-anamorphosis](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/time-space-anamorphosis/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/time-space-anamorphosis.test.ts)

---

### 5.9 `time-space-anamorphosis-azimuthal` (`REQ-GEN-029`)
* **Kind**: `cpu` (`variantGroup: "anamorphosis"`) | **Triggers**: `year`, `anamorphosisPercent`, `selectedCityCode`
* **Goal**: City-centered azimuthal ETG anamorphosis variant: keeps the pole city and `SMax`-connected cities fixed, stretches unpinned cities radially along their bearing from the pole using Dijkstra shortest travel times, and adjusts directional cone slopes `alpha'(i, theta)` to preserve ETG segment lengths.
* **Source & Tests**: [time-space-anamorphosis-azimuthal](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/compute/generators/time-space-anamorphosis-azimuthal/generator.ts) | [test](file:///home/abdou/workspace/shriveling_world_app-fluidity-rebuild/tests/generators/time-space-anamorphosis-azimuthal.test.ts)
