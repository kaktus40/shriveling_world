Audit: Flux de données — Dataset → Affichage

## TL;DR
- Canonical runtime overview: [`docs/runtime/README.md`](README.md)
- This file is the end-to-end trace from dataset ingestion to Babylon meshes.
- Cone-specific step coupling is now `tPays` + annual alpha dictionary + `tCones` + final geometry.

But: ce document trace la donnée depuis l'import dataset jusqu'aux meshes affichés.
Il qualifie les formats (type, unité, sens), décrit les étapes (fonctions / kernels), prototypes, sorties attendues et points d'attention (double-buffer, workers).

La sortie finale est désormais structurée autour de trois kernels de fin de
chaîne:

- `final-cones` pour les cônes;
- `final-countries` pour les pays;
- `final-curves` pour les courbes.

Le contrat cible de la couche pays est détaillé dans
[`docs/domain/final-countries-contract.md`](../domain/final-countries-contract.md).
Les chaînes équivalentes pour les cônes et les courbes sont décrites dans
[`docs/domain/final-cones-flow.md`](../domain/final-cones-flow.md) et
[`docs/domain/final-curves-flow.md`](../domain/final-curves-flow.md).

1) Vue synthétique
- Entrée: fichier(s) CSV/GeoJSON (src/lib/domain/data)
- Identification scientifique des CSV obligatoires (`cities`, `transportModes`, `transportModeSpeeds`, `transportNetwork`, `populations`) et fichiers additionnels `cityCode`
- Enrichissement relationnel conforme `master` / `toBabylon`: modes, vitesses, réseau, span historique, `Road`, alphas scientifiques
- Préparation dataset → PreparedDataset (prepareDataset)
- StaticTown precompute (city invariants, NED→ECEF matrices)
- DynamicTown (par année): per-year parameters (road alpha) cached by year
- Annual cone alpha dictionary: yearlyRoadAlphaRadians is the source contract formalized by T1 as `annualConeAlphaDictionaryByYear`, with a global compact `terrestrialLinks` vec2 buffer and per-city `cityLinkRanges` (Uint32Array stride 2: offset, count — un seul binding GPU) (⚠️ dictionnaire documenté mais pas encore en code — les données brutes existent dans `DynamicTownPrecompute`)
- tPays (boundary raycast): `computeTpaysCpu()` + shaders WebGPU/WebGL2 + backends + tests — ✅ implémenté dans T1
- RawCones: per-city per-azimuth alpha samples + raw rim positions (ECEF meters)
- ConeIntersections: scalar `tCones`, winning neighbor indices, distances (meters)
- FinalCones: finalConeGeometryEcef (Float32Array aligned vec4 per ray) — display-space coordinates (meters), using `tPays + tCones` and shared projection
- FinalCountries: countryGeometries[*].vertices — display-space country geometry already projected for Babylon by the shared `final-countries` kernel
- FinalCurves: curveVertexPositions (Float32Array) — display-space curve geometry, backed by a year-keyed cache when available
- Render adapter: buildAppConeMeshDescriptors / buildAppCountryMeshDescriptors / buildAppCurveMeshDescriptors convert the final buffers into Babylon meshes
- App IHM: the projection rail only reveals the settings required by the selected projection at each end of the mix. Hidden parameters remain internal to the projection contract and do not clutter the user interface.
- App IHM: the loading modal is shown only for explicit dataset validation; year and projection changes reuse the warm runtime without reopening a modal.

Le chemin scientifique interdit tout alpha derive de la population. Les alphas
proviennent uniquement de la formule historique:

```text
alpha = atan(sqrt((maxSpeed / speed)^2 - 1))
```

Le lot de reecriture est suivi dans
[`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

2) Types clés (qualifiés)
- Float32Array: vecteurs/positions en mètres (ECEF) ou radians selon le contexte
  - cityLonLatRadians: Float32Array (radians) [stride 2]
  - cityNed2EcefMatrices: Float32Array (meters, 4x4 column-major per city) [stride 16]
  - rawConeRimEcef: Float32Array (meters, vec4 per sample: x,y,z,1)
  - finalConeGeometryEcef: Float32Array (meters, vec4 per sample: x,y,z,1) — prêt à afficher
  - coneAlphaRadians / coneAlphaRadians buffers: Float32Array (radians)
- Uint32Array: indexes, counts, neighbor lists (unitless indices)
- Contracts / counts:
  - cityCount: number (count of cities)
  - azimuthSampleCount: number (samples per city, e.g., 360)

3) Cheminement détaillé (fonctions / kernels)
- Ingestion & préparation
  - inspectDatasetFiles(files) -> diagnostic structures
  - resolveDatasetManifest(inspected) -> manifest
  - prepareDataset(baseNetwork) -> PreparedDataset
    - Inputs: CSV/geojson
    - Outputs: PreparedDataset (city list, edges, etc.)

- Static town precompute
  - computeStaticTownPrecomputeCpu(input, options) -> StaticTownPrecompute
    - Produces: cityNed2Ecef matrices, overlapCandidate buffers, curve control points (meters / radians)
    - Consumers: raw cones, cone intersections
  - WebGPU static-town shader computes the matrix, pair invariant and curve-control buffers and is checked against CPU by browser readback parity.
  - WebGL2 static-town shader contract exists; CPU top-k remains the phase-1 neighbor selector.

- Dynamic town (per year)
  - computeScientificDynamicTownPrecomputeForYearCpu(merged, timeline, preparedDataset, staticTown, year) -> DynamicTownPrecompute
    - Produces: scalar roadAlpha, compact cityLinkOffsets/cityLinkCounts/terrestrialLinks, destination/azimuth/alpha debug arrays
    - Provides the annual alpha source later formalized as `annualConeAlphaDictionaryByYear`, including the compact `terrestrialLinks` payload and per-city `cityLinkOffsets` / `cityLinkCounts`
   - computeScientificTimeline emits an error diagnostic and clamps any terrestrial mode slower than Road to Road speed before alpha computation.

- Raw cone generation
  - computeRawConePrecomputeCpu(staticTown, dynamicTown, rawConeOptions) -> RawConePrecompute
    - Produces: coneAlphaRadians (radians), rawConeRimEcef (vec4 per ray in meters)
   - WebGL2/WebGPU raw-cones consume the same compact scientific buffers (`roadAlpha`, `cityLinkOffsets`, `cityLinkCounts`, `terrestrialLinks`) and are checked against the CPU oracle by e2e parity proofs.

- Cone intersections
  - runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, strategy, options) -> ConeIntersectionOraclePrecompute
    - Produces: tCones (scalar meters), winningNeighborCityIndexes, testedFaceCounts
    - Depends on the stage-2 alpha contract and on `tPays` for the cone/pays boundary coupling
    - WebGPU/WebGL2 passes implement partial / heuristic intersection kernels; outputs may be GPU buffers (double-buffer sets)

- Final cones (projection & country clipping)
  - computeFinalConePrecomputeCpu(coneIntersections, boundaryRaycast, earthRadiusMeters, projection) -> FinalConePrecompute
    - Converts `tCones`, clips by boundary, applies the selected start/end projection pair and emits Babylon-ready cone vertices
    - finalConeGeometryEcef: Float32Array (vec4 per ray) — consumer-ready
  - runWebGl2FinalConePass / runWebGpu final-cones WGSL/GLSL produce buffers (transform feedback or GPU storage buffer). In Phase-C these writes target double-buffer.back and orchestrator swaps to .front after compute.

- Final countries (boundary finalization & projection)
  - computeFinalCountriesCpu(boundaryPrecompute, projection, extrusionHeightMeters) -> FinalCountries
    - Finalizes only the country display vertices after boundary clipping, start/end projection application, and extrusion handling
    - countryGeometries[*].indexes and countryGeometries[*].uvs are already stable after stage 2 and are injected once into Babylon meshes
  - runWebGl2FinalCountriesPass / runWebGpuFinalCountriesPass dispatch the native WebGL2 / WebGPU `final-countries` kernels and follow the same replay rules as final-cones
  - the country meshes keep the historical world-map texture contract: the vertices are UV-mapped from geographic coordinates and Babylon reuses the shared earth map texture
  - the Babylon globe shell keeps a separate UV adapter contract: its sphere mapping is an application concern and must not be confused with the final country projection contract
  - after stage 2, the Babylon adapter clears the current country mesh list and rebuilds one mesh per country from the prepared geometries; this rebuild happens once per dataset load, not on every year or projection replay
  - the final country stage does not recalculate the stable topology contract: triangle indices and UVs remain fixed after stage 2 and only the vertex positions are replayed
  - the synthetic country texture remains the only Babylon material contract for countries; it is built from the earth map and the boundary overlay before the meshes are bound

- Final curves (similar path) -> CurveVertexBuffer (Float32Array positions)
  - computeScientificCurvePrecomputeForYearCpu(merged, timeline, preparedDataset, staticTown, year) -> ScientificCurvePrecompute
    - Reads `cityPairCurveControlsEcef`, preserves `[A,P,Q,B]` and `theta`, computes `modelledSpeedKph`, and emits historical `speedRatio`.
  - final curve vertices are emitted in display space and can be copied directly into Babylon curve meshes
  - the curve final stage may reuse a year-keyed cache of curve prerequisites
    so the year change only refreshes the final curve replay instead of
    rebuilding the whole curve setup

- Orchestration & session
  - CpuComputeBackend.computeFrame(...) : orchestrates parse→static→dynamic→raw→intersections→final steps; uses createInprocessWorker() or real Worker to offload CPU-heavy steps
  - WebGl2ComputeBackend & WebGpuComputeBackend: delegate earlier stages to CPU but run heavy kernels on GPU; they must ensure final outputs are converted to JS arrays when required by renderer

- App adapter & render
  - buildAppConeMeshDescriptors(result: ComputeResult, cities, projection...) -> AppConeMeshDescriptor[]
    - Reads result.geojsonRuns[i].finalCones.finalConeGeometryEcef (Float32Array) and maps to rims per city
- buildAppCountryMeshDescriptors(result: ComputeResult, countries, projection...) -> AppCountryMeshDescriptor[]
    - Reads result.geojsonRuns[i].finalCountries.countryGeometries and maps the projected vertices directly to Babylon country meshes
  - buildAppCurveMeshDescriptors(result: ComputeResult, projection...) -> AppCurveMeshDescriptor[]
    - Reads result.geojsonRuns[i].finalCurves.curveVertexPositions and maps to curve meshes
  - createAppConeMeshController(scene).update(descriptors) -> creates/updates Babylon Meshes
    - Uses VertexData.applyToMesh or updateVerticesData (positions, normals) with units in app-space (meters scaled to globe radius)
  - createAppCountryMeshController(scene).update(descriptors) -> creates/updates Babylon Meshes
    - Uses the final country triangulation and rebinds the filled meshes when the replay state changes

4) Prototypes (extraits)
- computeFinalConePrecomputeCpu(coneIntersections: ConeIntersectionOraclePrecompute, boundaryRaycast: BoundaryRaycastResult, earthRadiusMeters: number, projection?: ProjectionTransition): FinalConePrecompute

- runWebGl2FinalConePass(input: WebGl2FinalConesPassInput): Promise<WebGl2FinalConesPassResult>
  - Input includes WebGL2RenderingContext, computed buffers or GL handles, resources (program cache)
  - Writes to a transform-feedback buffer (finalConeGeometryEcefBuffer) — in Phase C this is assigned from getOrCreateGlDoubleBuffer(...).back

- getOrCreateGlDoubleBuffer(gl, key, target, size, usage) -> { front: WebGLBuffer, back: WebGLBuffer }
- swapGlDoubleBuffer(gl, key) -> void

- createAppConeMeshController(scene: Scene): AppConeMeshController
  - update(cones: AppConeMeshDescriptor[]) → void
  - Internally: compute positions Float32Array, indices Uint32Array, normals, then VertexData.applyToMesh(mesh, true) or mesh.updateVerticesData(...)

- createAppCountryMeshController(scene: Scene): AppCountryMeshController
  - update(countries: AppCountryMeshDescriptor[]) → void
  - Internally: keep one stable country mesh shell per topology and only refresh the country vertices when the replay state changes

- createAppCurveMeshController(scene: Scene): AppCurveMeshController
  - update(curves: AppCurveMeshDescriptor[]) → void
  - Internally: update curve vertices and reuse the same Babylon mesh shells when the year or start/end projection pair changes

5) Points d'attention / bugs observés
- Mismatch type: some GPU backends currently produce GPU buffers (GPUBuffer / WebGLBuffer) not converted to Float32Array — renderer expects Float32Array and skips if not one. (cônes manquants symptom)
- Double-buffer discipline: passes must write to .back, and orchestrator MUST swap to make .front visible; render must consume .front or readback JS arrays from .front.
- Workerization: compute worker may produce JS objects (Float32Array) or transfer ArrayBuffers. When GPU compute produced GPU buffers, a copy/readback is required to get CPU-side Float32Array for renderer.

6) Événements et étapes à déclencher
- Dataset change (new dataset): full pipeline: ingestion → prepare → staticTown → dynamicTown → rawCones → coneIntersections → finalCones → finalCountries → finalCurves → render. Cache staticTown when dataset unchanged.
- Year change: reuse the year-keyed DynamicTown cache, then replay from rawCones -> coneIntersections -> finalCones -> finalCountries -> finalCurves (if curves enabled). Strategy: keep staticTown cached; coalesce rapid year edits onto the next animation frame so the runtime stays responsive without redoing upstream stages.
- Projection change: only finalCones, finalCountries and finalCurves need re-projection (start/end projection settings applied in the final stage). If projection only, avoid re-running intersections/raw cones/staticTown and keep the replay queued on the next frame.
- Small UI interactions (camera, selection) should not trigger compute; only rebind render descriptors to existing final data.
- The Babylon viewport starts without a visible globe shell. The globe and atmosphere are shown only after a dataset is available and renderable geometry has been loaded.
- The runtime is warmed on mount, so the browser GPU kernels stay alive between year and projection replays.

7) Suggestions pour fluidité (regroupement et coalescing)
- Cache staticTown indefinitely per dataset. Recompute only if dataset changes.
- On year/projection rapid updates: coalesce on the next animation frame and run only necessary downstream stages:
  - Year change: reuse dynamicTown from the cache, then recompute rawCones -> intersections -> finalCones -> finalCountries (and curves if enabled)
  - Projection change: recompute finalCones (project and clip), finalCountries and finalCurves; avoid upstream recompute
- Prefer worker-based CPU precompute (already scaffolded) transferring final arrays (ArrayBuffer) back via transferList to main for binding into meshes; for GPU-based passes, ensure readback of front buffer to Float32Array before building App descriptors (or adapt renderer to consume GPU buffers via OffscreenWebGL if feasible)
- Ensure double-buffer swaps occur atomically after compute and before render frame binds the data

8) Diagnostic additions to implement
- Instrument counts: number of buffer allocations per frame, shader compile times, swap latencies
- On finalCones path: if finalCones exists but not a Float32Array, log origin backend and whether a .front exists (for GPU path)

9) Diagram (synthèse)
- ![Dataset change to render](diagrams/rendering/01-dataset-change-to-render.svg)
- ![Babylon mesh lifecycle](diagrams/rendering/02-babylon-mesh-lifecycle.svg)

---
Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>
