# Data Dictionary — Shriveling World Fluidity Rebuild

**Version:** 1.0 (2026-08-26)  
**Purpose:** Complete inventory of all data structures generated, transformed, and consumed across CPU Oracle, WebGL2, and WebGPU profiles. Complements binding manifests in `src/lib/compute/gpu/manifests/`.

---

## 1. Static Town — Precompute (Dataset-Scoped, CPU + GPU)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 1 | **cityNed2EcefMatrices** | `assembleStaticTownPrecompute` → `computeStaticTownPrecomputeWithWebGl2` / `computeStaticTownPrecomputeWebGpu` | `Float32Array[cityCount*16]` / `WebGLTexture` RGBA32F (cityCount×4) / `StorageBuffer` `array<vec4<f32>>` | `cityCount × 64 B` | Raw cones (both passes), cone intersections, final cones | CPU array / GPU texture / GPU buffer | Dataset-scoped (static topology) |
| 2 | **overlapCandidates** | `buildNeighborCandidateDataFromMatrices` | `Uint32Array[cityCount*neighborLimit]` / `WebGLTexture` R32UI (neighborLimit×cityCount) / `StorageBuffer` `array<u32>` | `cityCount × neighborLimit × 4 B` | Cone intersections (Pass B) | CPU array / GPU texture / GPU buffer | Dataset-scoped |
| 3 | **overlapCandidateCounts** | `buildNeighborCandidateDataFromMatrices` | `Uint32Array[cityCount]` / `WebGLTexture` R32UI (cityCount×1) / `StorageBuffer` `array<u32>` | `cityCount × 4 B` | Cone intersections (Pass B) | CPU array / GPU texture / GPU buffer | Dataset-scoped |
| 4 | **pairwiseTable** | `buildPairwiseTableFromMatrices` | `{ azimuthBits: Uint32Array[cityCount²], distanceRadians: Float32Array[cityCount²] }` / N/A / `StorageBuffer` packed u32 pairs | `cityCount² × 8 B` | Edge-alpha phase (azimuth atlas), CPU oracle reference | CPU arrays / GPU buffer | Dataset-scoped |
| 5 | **curveInvariantAtlas** | `buildAnnualCurveSamplesForPreparedDataset` | `CurveInvariantAtlas` (4 arrays) / N/A / N/A | `curveCount × 48 B` | Final cones (curves) | CPU arrays | Dataset-scoped |

---

## 2. Edge-Alpha Phase — Topology-Scoped (Dataset-Scoped)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 6 | **EdgeAlphaAtlas** | `buildEdgeAlphaAtlas` | `{ records: Uint32Array[totalEdges*3], modeDenseIndexes: Uint32Array[totalEdges], edgePairIndexes: Uint32Array[totalEdges], cityRanges: Uint32Array[cityCount*2], modes: { terrestrialModeBits, codeByDenseIndex } }` | `totalEdges × 16 B + cityCount × 8 B` | `computeEdgeAlphaPhase`, GPU edge-alpha kernels | CPU arrays | Dataset-scoped |
| 7 | **ModeAlphaTable** | `buildModeAlphaTable` (via `computeScientificTimeline`) | `Float32Array[yearCount*denseModeCount]` / `WebGLTexture` R32F (denseModeCount×yearCount) / `StorageBuffer` `array<f32>` | `yearCount × denseModeCount × 4 B` | Edge-alpha phase, raw cones (roadAlpha fallback) | CPU array / GPU texture / GPU buffer | Dataset-scoped |
| 8 | **EdgeAlphaPhaseOutput** | `computeEdgeAlphaPhase` (CPU) / `runEdgeAlphaPhaseWebGpu` (GPU readback) / `runEdgeAlphaPhaseWebGpuFused` | **CPU:** 6 arrays (`yearOffsets`, `cityRanges`, `edgeAzimuthRadians`, `edgeAlphaRadians`, `edgeDestinationCityIndexes`, `edgeTransportModeCodes`)<br>**GPU readback:** single `Float32Array[yearCount*totalEdges*2]` → assembled on CPU<br>**GPU-resident:** `phaseBuffer: GPUBuffer` (`vec2<f32>[yearCount*totalEdges]`) + `edgePairIndexesBuffer` | `yearCount × totalEdges × 8 B` (+ indices) | `buildAnnualConeSamplesFromPhase`, `runFilterPhaseWebGpu` | CPU arrays / GPU buffer (resident) | Dataset-scoped (GPU-resident kept alive) |
| 9 | **GpuResidentAlphaChain** | `runEdgeAlphaPhaseWebGpu` (with `gpuResident=true`) | N/A / N/A / `{ phaseBuffer, edgePairIndexesBuffer, totalEdges, cityCount, yearCount }` | 2 GPU buffers | `runFilterPhaseWebGpu` (raw cones) | GPU buffers | Dataset-scoped (destroyed on dataset change) |

---

## 3. Annual Cone Samples — Per-Year (Ephemeral CPU, Not Used in GPU-Native)

| # | Name | Origin | Format | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------|------|-----------|-----------|----------|
| 10 | **AnnualConeSamples** | `buildAnnualConeSamplesFromPhase` | `{ cityEdgeOffsets: Uint32Array[cityCount], cityEdgeCounts: Uint32Array[cityCount], edgeAzimuthRadians: Float32Array[linkCount], edgeAlphaRadians: Float32Array[linkCount], edgeDestinationCityIndexes: Uint32Array[linkCount], edgeTransportModeCodes: Uint32Array[linkCount] }` | `linkCount × 20 B + cityCount × 8 B` | `buildAnnualConeLinks` (CPU path only) | CPU arrays | Per-year (ephemeral) |

---

## 4. Cone Links — Per-Year (Uploaded to GPU)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 11 | **ConeLinks** (`terrestrialLinks` + `cityLinkRanges`) | `buildAnnualConeLinks` (CPU) / `runFilterPhaseWebGpu` (GPU filter) | **CPU:** `Float32Array[linkCount*2]` + `Uint32Array[cityCount*2]`<br>**WebGL2:** `WebGLTexture` RG32F (linkCount×1) + `WebGLTexture` RG32UI (cityCount×1)<br>**WebGPU:** `StorageBuffer` `array<f32>` + `array<u32>` **OR** `FilterOutputBuffers` (3 GPU buffers) | `linkCount × 8 B + cityCount × 8 B` | Raw cones kernel (`select_cone_alpha`) | CPU arrays / GPU textures / GPU buffers | Per-year (rebuilt each annual dispatch) |

---

## 5. Raw Cones — Pass A (Per Annual Dispatch)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 12 | **Raw Rim ECEF** (Pass A output / Pass B input) | Raw cones kernel (`raw-cones/webgpu.wgsl`, `raw-cones/webgl2-tf.vert`) | **CPU:** `Float32Array[rayCount*4]` (xyzw)<br>**WebGL2:** `WebGLTexture` RGBA32F (azimuthSampleCount × cityCount) via PIXEL_UNPACK_BUFFER from TF<br>**WebGPU:** `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]` | `rayCount × 16 B` = `cityCount × azimuthSampleCount × 16 B` | Cone intersections (Pass B), Final cones (readback) | CPU array / GPU texture / GPU buffer | Per-dispatch (ephemeral within fused cones) |
| 13 | **Raw Cones Uniforms** | `buildConeRawUniformBlock` | **CPU:** N/A<br>**WebGL2:** 2×`uniform vec4`<br>**WebGPU:** Storage buffer `RawConeUniforms { values: vec4, cone_params: vec4 }` @binding(0) | 32 B | Raw cones kernel | GPU buffer | Per-dispatch |

---

## 6. Cone Intersections — Pass B (Per Annual Dispatch)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 14 | **Fused Cones Output** (Pass B: xyz + tCone) | Intersections kernel (`cone-intersections/webgpu.wgsl`, `cone-intersections/webgl2-tf.vert`) | **CPU:** `Float32Array[rayCount*4]`<br>**WebGL2:** `WebGLTexture` RGBA32F (padded) via PIXEL_UNPACK_BUFFER from TF<br>**WebGPU:** `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]` | `rayCount × 16 B` | Final cones, CPU readback | CPU array / GPU texture / GPU buffer | Per-year (ephemeral per annual dispatch) |
| 15 | **Cone Intersection Uniforms** | `buildConeIntersectionUniformBlock` | **CPU:** N/A<br>**WebGL2:** `uniform vec4` + `uniform float`<br>**WebGPU:** Storage buffer `ConeIntersectionUniforms` @binding(4) | 32 B | Cone intersections kernel | GPU buffer | Per-dispatch |

---

## 7. Final Cones — Combined Pass (Per Frame)

| # | Name | Origin | Format (CPU / WebGL2 / WebGPU) | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------------------------------|------|-----------|-----------|----------|
| 16 | **Final Cone Geometry** | Final cones kernel | **CPU:** `Float32Array[rayCount*3*4]`<br>**WebGL2:** TF output buffer → `WebGLDataBuffer`<br>**WebGPU:** `GPUBuffer` STORAGE `array<vec4<f32>>` @binding(4) | `rayCount × 48 B` | Rendering (Babylon mesh) | CPU array / GPU buffer | Per-frame |
| 17 | **Final Cone UVs** | Final cones kernel | **CPU:** `Float32Array[cityCount*(azimuthSampleCount+1)*2]`<br>**WebGL2:** TF output buffer → `WebGLDataBuffer`<br>**WebGPU:** `GPUBuffer` STORAGE `array<f32>` @binding(5) | `cityCount × (azimuthSampleCount+1) × 8 B` | Rendering (texture coords) | CPU array / GPU buffer | Per-frame |
| 18 | **tPays** (country ray cast) | `dispatchTpays` | **CPU:** `Float32Array[rayCount]`<br>**WebGL2:** `WebGLTexture` R32F (azimuthSampleCount × cityCount)<br>**WebGPU:** `GPUBuffer` STORAGE `array<f32>` @binding(3) | `rayCount × 4 B` | Final cones (restriction mode 2/3) | CPU array / GPU texture / GPU buffer | Per-frame |
| 19 | **Combined Raw+Final Uniforms** | `buildCombinedRawFinalUniformBlock` | **CPU:** N/A<br>**WebGL2:** 7×`uniform vec4`<br>**WebGPU:** Storage buffer `CombinedRawFinalUniforms` @binding(0) | 112 B | Final cones kernel | GPU buffer | Per-dispatch |

---

## 8. GPU Filter Phase — WebGPU Only (Per Year)

| # | Name | Origin | Format | Size | Consumers | Residency | Lifetime |
|---|------|--------|--------|------|-----------|-----------|----------|
| 20 | **FilterOutputBuffers** | `prepareFilterOutputBuffers` | `{ terrestrialLinks: GPUBuffer, cityLinkRanges: GPUBuffer, counterBuffer: GPUBuffer }` | `linkCount*8 + cityCount*8 + 32 B` | Raw cones kernel (Pass A) | GPU buffers | Per-year (reused across dispatches if same topology) |
| 21 | **Filter Uniforms** | `runFilterPhaseWebGpu` | `GPUBuffer` UNIFORM `FilterUniforms { year_index, total_edges, city_count, _pad }` | 16 B | Filter kernel (3 passes) | GPU buffer | Per-filter-dispatch |

---

## Profile Comparison Matrix

| Data Structure | CPU Oracle | WebGL2 | WebGPU (Babylon) | WebGPU (Raw) |
|---|---|---|---|---|
| cityNed2EcefMatrices | `Float32Array` | `WebGLTexture` RGBA32F | `StorageBuffer` | `RawStorageBuffer` |
| overlapCandidates | `Uint32Array` | `WebGLTexture` R32UI | `StorageBuffer` | `RawStorageBuffer` |
| overlapCandidateCounts | `Uint32Array` | `WebGLTexture` R32UI | `StorageBuffer` | `RawStorageBuffer` |
| pairwiseTable | 2 arrays | N/A | `StorageBuffer` | `GPUBuffer` |
| modeAlphaTable | `Float32Array` | `WebGLTexture` R32F | `StorageBuffer` | `GPUBuffer` |
| EdgeAlphaPhaseOutput | 6 CPU arrays | TF→readback→CPU | **Readback** OR **GPU-resident** | Same |
| GpuResidentAlphaChain | N/A | N/A | ✅ 2 GPU buffers | ✅ Same |
| AnnualConeSamples | 6 CPU arrays | N/A (skipped) | N/A (skipped) | N/A |
| ConeLinks | 2 CPU arrays | 2 WebGLTextures | 2 StorageBuffers **OR** FilterOutputBuffers | 2 RawStorageBuffers **OR** FilterOutputBuffers |
| FilterOutputBuffers | N/A | N/A | ✅ 3 StorageBuffers | ✅ 3 GPUBuffers |
| Raw Rim ECEF (Pass A) | `Float32Array` | WebGLTexture RGBA32F | **Shared StorageBuffer** | **Shared GPUBuffer** |
| Fused Cones (Pass B) | `Float32Array` | WebGLTexture RGBA32F | **Shared StorageBuffer** | **Shared GPUBuffer** |
| Final Cone Geometry | `Float32Array` | TF buffer | StorageBuffer | RawStorageBuffer |

---

## Key Architectural Invariants

| Aspect | CPU | WebGL2 | WebGPU (Raw) |
|---|---|---|---|
| **Pass A → Pass B** | Direct array | TF buffer → PIXEL_UNPACK_BUFFER → Texture | **Same GPUBuffer** (zero copy) |
| **Pass B → Final** | Direct array | TF buffer → PIXEL_UNPACK_BUFFER → Texture | **Same GPUBuffer** (zero copy) |
| **Edge-alpha → Raw cones** | CPU `buildAnnualConeLinks` → upload | CPU `buildAnnualConeLinks` → upload textures | CPU upload **OR** GPU filter (zero CPU) |
| **Uniforms** | Inline constants | `uniform vec4` | Storage buffer structs |

---

## Shader Binding Contracts

See `src/lib/compute/gpu/manifests/wgl2.manifest.ts` and `wgpu.manifest.ts` for authoritative binding indices.