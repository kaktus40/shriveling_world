# Data Dictionary — Shriveling World Fluidity Rebuild

**Version:** 2.0 (2026-08-26)
**Purpose:** Complete inventory of all data structures generated, transformed, and consumed across CPU Oracle, WebGL2, and WebGPU profiles. Complements binding manifests in `src/lib/compute/gpu/manifests/`.

> **Lifetime glossary**
> - **Dataset-scoped** : durée de vie du dataset/topologie, recalculé uniquement si la topologie change.
> - **Topology-scoped** : dépend de la topologie et d’`azimuthSampleCount`; recalculé si la topologie ou le sampling change.
> - **On-demand** : recalculé uniquement sur événement explicite (changement d’année, de topologie, de projection), **pas** au mouvement de caméra.
> - **Per-dispatch** : recalculé à chaque lancement de compute/dispatch annuel.
> - **Per-frame** : recalculé chaque frame (seulement ce qui est vraiment dépendant de la vue).

---

## WebGPU (Raw / Native)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGpu`
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `cityCount × 64 B`
  - Consumers : raw cones (Pass A/B), cone intersections, final cones
  - Residency : GPU buffer
  - Lifetime : dataset-scoped

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `createStaticTownSelectionGpuRunner.run`
  - Format : `StorageBuffer` `array<u32>`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Consumers : cone intersections (Pass B)
  - Residency : GPU buffer
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `runPairwiseTableWebGpu` / `runPairwiseTableWebGpuGpuResident`
  - Format : `GPUBuffer` packed `u32` pairs (distance + azimuthBits)
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles (villes liées par un edge ou plus proches voisins) sont conservées
  - Consumers : edge-alpha phase (azimuth atlas), CPU oracle reference
  - Residency : GPU buffer
  - Lifetime : dataset-scoped

- **curveInvariantAtlas**
  - Origin : `buildCurveInvariantAtlas`
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 48 B`
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Consumers : `computeEdgeAlphaPhase`, GPU edge-alpha kernels
  - Residency : CPU arrays
  - Lifetime : topology-scoped

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `StorageBuffer` `array<f32>`
  - Size : `yearCount × denseModeCount × 4 B`
  - Consumers : edge-alpha phase, raw cones (roadAlpha fallback)
  - Residency : GPU buffer
  - Lifetime : topology-scoped

- **EdgeAlphaPhaseOutput**
  - Origin : `runEdgeAlphaPhaseWebGpu` / `runEdgeAlphaPhaseWebGpuFused`
  - Format : GPU-resident `phaseBuffer` (`vec2<f32>[yearCount*totalEdges]`) + `edgePairIndexesBuffer`
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Consumers : `buildAnnualConeSamplesFromPhase`, `runFilterPhaseWebGpu`
  - Residency : GPU buffers
  - Lifetime : topology-scoped (conservé tant que la topologie ne change pas)

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 20 B + cityCount × 8 B`
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU) / `runFilterPhaseWebGpu` (GPU filter)
  - Format : `StorageBuffer` `array<f32>` + `array<u32>` **ou** `FilterOutputBuffers` (3 GPU buffers)
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Consumers : raw cones kernel (`select_cone_alpha`)
  - Residency : GPU buffers
  - Lifetime : per-year (reconstruit à chaque dispatch annuel)

### Raw Cones — Pass A (per-dispatch)

- **Raw Rim ECEF**
  - Origin : raw cones kernel (`raw-cones/webgpu.wgsl`)
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]`
  - Size : `rayCount × 16 B`
  - Consumers : cone intersections (Pass B)
  - Residency : GPU buffer
  - Lifetime : per-dispatch (éphémère au sein de fused cones)

- **Raw Cones Uniforms**
  - Origin : `buildConeRawUniformBlock`
  - Format : `StorageBuffer` `RawConeUniforms { values: vec4, cone_params: vec4 }` @binding(0)
  - Size : 32 B
  - Consumers : raw cones kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch

### Cone Intersections — Pass B (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : intersections kernel (`cone-intersections/webgpu.wgsl`)
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]`
  - Size : `rayCount × 16 B`
  - Consumers : final cones, CPU readback
  - Residency : GPU buffer
  - Lifetime : per-year (ephemeral per annual dispatch)

- **Cone Intersection Uniforms**
  - Origin : `buildConeIntersectionUniformBlock`
  - Format : `StorageBuffer` `ConeIntersectionUniforms` @binding(4)
  - Size : 32 B
  - Consumers : cone intersections kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch

### Final Cones (on-demand)

- **Final Cone Geometry**
  - Origin : final cones kernel
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>` @binding(4)
  - Size : `rayCount × 48 B`
  - Consumers : rendering (Babylon mesh)
  - Residency : GPU buffer
  - Lifetime : on-demand (recalculé sur événement : changement d’année, topologie, projection; **pas** au mouvement de caméra)

- **Final Cone UVs**
  - Origin : final cones kernel
  - Format : `GPUBuffer` STORAGE `array<f32>` @binding(5)
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Consumers : rendering (texture coords)
  - Residency : GPU buffer
  - Lifetime : on-demand

- **tPays** (country ray cast)
  - Origin : `dispatchTpays`
  - Format : `GPUBuffer` STORAGE `array<f32>` @binding(3)
  - Size : `rayCount × 4 B`
  - Consumers : final cones (restriction mode 2/3)
  - Residency : GPU buffer
  - Lifetime : topology-scoped (dépend des frontières de pays et d’`azimuthSampleCount`)

- **Combined Raw+Final Uniforms**
  - Origin : `buildCombinedRawFinalUniformBlock`
  - Format : `StorageBuffer` `CombinedRawFinalUniforms` @binding(0)
  - Size : 112 B
  - Consumers : final cones kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch

### GPU Filter Phase — WebGPU Only (per-year)

- **FilterOutputBuffers**
  - Origin : `prepareFilterOutputBuffers`
  - Format : 3 GPU buffers (`terrestrialLinks`, `cityLinkRanges`, `counterBuffer`)
  - Size : `linkCount*8 + cityCount*8 + 32 B`
  - Consumers : raw cones kernel (Pass A)
  - Residency : GPU buffers
  - Lifetime : per-year (réutilisé entre dispatches si même topologie)

- **Filter Uniforms**
  - Origin : `runFilterPhaseWebGpu`
  - Format : `GPUBuffer` UNIFORM `FilterUniforms`
  - Size : 16 B
  - Consumers : filter kernel (3 passes)
  - Residency : GPU buffer
  - Lifetime : per-filter-dispatch

---

## WebGL2 (Babylon + Transform Feedback fallback)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGl2`
  - Format : `WebGLTexture` RGBA32F (cityCount×4) + readback CPU `Float32Array[cityCount*16]`
  - Size : `cityCount × 64 B`
  - Consumers : raw cones (both passes), cone intersections, final cones
  - Residency : GPU texture / CPU array
  - Lifetime : dataset-scoped

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `runStaticTownSelectionWebGl2`
  - Format : `WebGLTexture` R32UI (neighborLimit×cityCount) + R32UI (cityCount×1) + readback CPU `Uint32Array`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Consumers : cone intersections (Pass B)
  - Residency : GPU texture / CPU array
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `buildPairwiseTableFromMatrices(gpuMatrices, cityCount)` (ECEF cross/dot products, CPU fallback)
  - Format : CPU arrays (`Uint32Array` + `Float32Array`), puis upload texture RG32F pour Pass A
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles sont conservées
  - Consumers : edge-alpha phase (azimuth atlas), CPU oracle reference
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

- **curveInvariantAtlas**
  - Origin : `buildCurveInvariantAtlas`
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 48 B`
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Consumers : `computeEdgeAlphaPhase`, GPU edge-alpha kernels
  - Residency : CPU arrays
  - Lifetime : topology-scoped

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `WebGLTexture` R32F (denseModeCount×yearCount)
  - Size : `yearCount × denseModeCount × 4 B`
  - Consumers : edge-alpha phase, raw cones (roadAlpha fallback)
  - Residency : GPU texture
  - Lifetime : topology-scoped

- **EdgeAlphaPhaseOutput**
  - Origin : `computeEdgeAlphaPhase` (CPU) / `runEdgeAlphaPhaseWebGl2` (TF + readback)
  - Format : CPU arrays (6 arrays) après readback TF
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Consumers : `buildAnnualConeSamplesFromPhase`, `runFilterPhaseWebGl2`
  - Residency : CPU arrays
  - Lifetime : topology-scoped

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 20 B + cityCount × 8 B`
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU) / `runFilterPhaseWebGl2` (GPU filter)
  - Format : `WebGLTexture` RG32F (linkCount×1) + `WebGLTexture` RG32UI (cityCount×1)
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Consumers : raw cones kernel (`select_cone_alpha`)
  - Residency : GPU textures
  - Lifetime : per-year (reconstruit à chaque dispatch annuel)

### Raw Cones — Pass A (per-dispatch)

- **Raw Rim ECEF**
  - Origin : raw cones kernel (`raw-cones/webgl2-tf.vert`)
  - Format : `WebGLTexture` RGBA32F (azimuthSampleCount × cityCount) via PIXEL_UNPACK_BUFFER from TF
  - Size : `rayCount × 16 B`
  - Consumers : cone intersections (Pass B)
  - Residency : GPU texture
  - Lifetime : per-dispatch (éphémère au sein de fused cones)

- **Raw Cones Uniforms**
  - Origin : `buildConeRawUniformBlock`
  - Format : 2× `uniform vec4`
  - Size : 32 B
  - Consumers : raw cones kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch

### Cone Intersections — Pass B (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : intersections kernel (`cone-intersections/webgl2-tf.vert`)
  - Format : `WebGLTexture` RGBA32F (padded) via PIXEL_UNPACK_BUFFER from TF
  - Size : `rayCount × 16 B`
  - Consumers : final cones, CPU readback
  - Residency : GPU texture
  - Lifetime : per-year (ephemeral per annual dispatch)

- **Cone Intersection Uniforms**
  - Origin : `buildConeIntersectionUniformBlock`
  - Format : `uniform vec4` + `uniform float`
  - Size : 32 B
  - Consumers : cone intersections kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch

### Final Cones (on-demand)

- **Final Cone Geometry**
  - Origin : final cones kernel
  - Format : TF output buffer → `WebGLDataBuffer`
  - Size : `rayCount × 48 B`
  - Consumers : rendering (Babylon mesh)
  - Residency : CPU array / GPU buffer
  - Lifetime : on-demand (recalculé sur événement : changement d’année, topologie, projection; **pas** au mouvement de caméra)

- **Final Cone UVs**
  - Origin : final cones kernel
  - Format : TF output buffer → `WebGLDataBuffer`
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Consumers : rendering (texture coords)
  - Residency : CPU array / GPU buffer
  - Lifetime : on-demand

- **tPays** (country ray cast)
  - Origin : `dispatchTpays`
  - Format : `WebGLTexture` R32F (azimuthSampleCount × cityCount)
  - Size : `rayCount × 4 B`
  - Consumers : final cones (restriction mode 2/3)
  - Residency : GPU texture
  - Lifetime : topology-scoped (dépend des frontières de pays et d’`azimuthSampleCount`)

- **Combined Raw+Final Uniforms**
  - Origin : `buildCombinedRawFinalUniformBlock`
  - Format : 7× `uniform vec4`
  - Size : 112 B
  - Consumers : final cones kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch

---

## CPU Oracle (Reference)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGl2` readback / `computeStaticTownPrecomputeWebGpu` readback
  - Format : `Float32Array[cityCount*16]`
  - Size : `cityCount × 64 B`
  - Consumers : `assembleStaticTownPrecompute`, `buildNeighborCandidateDataFromMatrices`
  - Residency : CPU array
  - Lifetime : dataset-scoped

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `assembleStaticTownPrecompute`
  - Format : `Uint32Array[cityCount*neighborLimit]` + `Uint32Array[cityCount]`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Consumers : parity comparison, topology analysis
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `buildPairwiseTableFromMatrices(cityNed2EcefMatrices, cityCount)`
  - Format : `{ azimuthBits: Uint32Array, distanceRadians: Float32Array }`
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles sont conservées
  - Consumers : CPU oracle reference, edge-alpha phase (azimuth atlas)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

- **curveInvariantAtlas**
  - Origin : `buildCurveInvariantAtlas`
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 48 B`
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Consumers : `computeEdgeAlphaPhase`
  - Residency : CPU arrays
  - Lifetime : topology-scoped

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `Float32Array[yearCount*denseModeCount]`
  - Size : `yearCount × denseModeCount × 4 B`
  - Consumers : edge-alpha phase
  - Residency : CPU array
  - Lifetime : topology-scoped

- **EdgeAlphaPhaseOutput**
  - Origin : `computeEdgeAlphaPhase` (CPU)
  - Format : 6 CPU arrays (`yearOffsets`, `cityRanges`, `edgeAzimuthRadians`, `edgeAlphaRadians`, `edgeDestinationCityIndexes`, `edgeTransportModeCodes`)
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Consumers : `buildAnnualConeSamplesFromPhase`
  - Residency : CPU arrays
  - Lifetime : topology-scoped

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 20 B + cityCount × 8 B`
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU)
  - Format : `Float32Array[linkCount*2]` + `Uint32Array[cityCount*2]`
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Consumers : raw cones kernel (CPU path)
  - Residency : CPU arrays
  - Lifetime : per-year

### Raw Cones — CPU Reference (per-dispatch)

- **Raw Rim ECEF**
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*4]`
  - Size : `rayCount × 16 B`
  - Consumers : cone intersections (CPU reference), final cones (CPU reference)
  - Residency : CPU array
  - Lifetime : per-dispatch

### Cone Intersections — CPU Reference (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*4]`
  - Size : `rayCount × 16 B`
  - Consumers : final cones (CPU reference), parity comparison
  - Residency : CPU array
  - Lifetime : per-year (ephemeral per annual dispatch)

### Final Cones — CPU Reference (on-demand)

- **Final Cone Geometry**
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*3*4]`
  - Size : `rayCount × 48 B`
  - Consumers : rendering (Babylon mesh, CPU fallback)
  - Residency : CPU array
  - Lifetime : on-demand (recalculé sur événement; pas au mouvement de caméra)

- **Final Cone UVs**
  - Origin : CPU reference implementation
  - Format : `Float32Array[cityCount*(azimuthSampleCount+1)*2]`
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Consumers : rendering (texture coords)
  - Residency : CPU array
  - Lifetime : on-demand

- **tPays**
  - Origin : `dispatchTpays` (CPU fallback)
  - Format : `Float32Array[rayCount]`
  - Size : `rayCount × 4 B`
  - Consumers : final cones (restriction mode 2/3)
  - Residency : CPU array
  - Lifetime : topology-scoped

---

## Kernels manquants à implémenter

- **Kernel courbes** : transformée des `curveInvariantAtlas` en géométrie de cônes finals (CPU actuel, manque en GPU natif)
- **Kernel pays** : `dispatchTpays` existe en CPU; manque l’équivalent GPU natif pour WebGPU/WebGL2

---

## Notes de conception

- **Raw Rim ECEF** n’est **pas** consommé par final-cones en readback. Final-cones consomme **Fused Cones Output** (xyz + tCone), qui intègre déjà Raw Rim ECE + tCone.
- **Final Cone Geometry / UVS / tPays** ont une durée de vie **on-demand**, pas per-frame. Ils ne sont recalculés que sur événement explicite (changement d’année, topologie, projection). Un mouvement de caméra ne déclenche pas leur recalcul.
- **tPays** a la durée de vie de la topologie, car il dépend des frontières des pays et d’`azimuthSampleCount`.
- **pairwiseTable** en production ne stocke pas `cityCount²` paires, mais seulement les paires utiles (villes liées par un edge ou plus proches voisins).
