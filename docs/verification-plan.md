# Verification Plan — Data Integrity & Format Mismatch Hypotheses

**Date:** 2026-08-26  
**Context:** WebGL2 raw-rim 595 km mismatch vs CPU oracle; WebGPU GPU filter diverges from CPU `buildAnnualConeLinks`.

---

## Hypotheses to Verify

### H1: Format Mismatch in Texture/Buffer Upload
**Suspect:** Data written as `RG32F` but shader expects `RGBA32F`, or stride mismatch, or channel swizzle.

| Check | Method | Location |
|-------|--------|----------|
| WebGL2 `cityLinksTexture` format vs shader `sampler2D` read | Compare `texImage2D` call (line 665-671) with `texelFetch(...).rg` in `webgl2-tf.vert` (lines 20-26) | `webgl2-cone-runtime.ts:659-671` vs `webgl2-tf.vert:20-26` |
| WebGL2 `cityLinkRangesTexture` format vs shader `usampler2D` read | Compare `RG32UI` upload (line 680) with `texelFetch(...).rg` in shader (lines 28-30) | `webgl2-cone-runtime.ts:674-681` vs `webgl2-tf.vert:28-30` |
| WebGL2 `cityMatricesTexture` packing vs shader `texelFetch(..., row).xyz` | Verify `packCityMatricesColumns` output matches `ivec2(cityIndex, row)` access pattern | `final-cone-geometry.ts:10-29` vs `webgl2-tf.vert:16-18,125-127` |
| WebGPU `city_links` storage buffer stride vs shader `city_links[link_index * 2u]` | Verify `terrestrialLinks` layout matches `array<f32>` indexing | `webgpu-raw-cone.ts:749` vs `webgpu.wgsl:72-73` |
| WebGPU `city_link_ranges` stride vs shader `city_link_ranges[range_base + 1u]` | Verify `cityLinkRanges` layout matches `array<u32>` | `webgpu-raw-cone.ts:750` vs `webgpu.wgsl:56-58` |

### H2: GPU Data Corruption / Incomplete Upload
**Suspect:** Buffer too small, partial write, or stale data from previous dispatch.

| Check | Method | Location |
|-------|--------|----------|
| WebGPU `RawStorageBuffer.update()` growth logic | Verify `RawStorageBuffer.update()` reallocates when `view.byteLength > this.byteLength` | `webgpu-raw-cone.ts:213-228` |
| WebGL2 texture capacity vs actual link count | Verify `linkTexCapacity >= linkCount` and padding correct | `webgl2-cone-runtime.ts:653-671` |
| WebGPU `filterOutputs.terrestrialLinks` capacity vs `runFilterPhaseWebGpu` scatter output | Verify `prepareFilterOutputBuffers` allocates `totalEdges * 8` bytes (vec2 per edge) | `edge-alpha-phase-runtime.ts:160-175` |
| WebGL2 `outputBuffer` size vs `rayCount * 16` | Verify `outputByteLength` covers all rays | `webgl2-cone-runtime.ts:319-320` |

### H3: Link Set Divergence (WebGPU Filter vs CPU)
**Root cause identified:** WebGPU 3-pass filter on raw phase buffer (`phase.y < 0.0` sentinel) vs CPU `buildAnnualConeLinks` on readback phase (only active edges).

| Check | Method | Location |
|-------|--------|----------|
| Compare filter scatter output vs CPU `buildAnnualConeLinks` | Add diagnostic to dump both link sets for same year/city | New diagnostic test |
| Verify `phaseValues[base+1] < 0.0` matches CPU `alpha >= 0` filter | Check `assemblePhaseOutput` line 111 vs filter shader line 21,45 | `edge-alpha-phase-runtime.ts:111` vs `filter-phase.wgsl:21,45` |
| Verify prefix-sum produces same `cityLinkRanges` as CPU `buildCityLinkRanges` | Compare GPU `city_link_ranges` buffer vs CPU output | `filter-phase.wgsl:27-36` vs `lookups.ts:???` |

### H4: CPU Oracle Link Source Divergence
**Confirmed:** CPU oracle uses `buildAnnualLinks` (float64 `atan2` on ECEF positions) vs GPU uses phase azimuths.

| Action | Status |
|--------|--------|
| Align CPU oracle to use phase azimuths (atlas lookup) | **Required for true kernel parity** — see plan below |

### H5: Precision Accumulation in WebGL2 Texture Path
**Observed:** WebGL2 raw-rim 595 km vs WebGPU 124 m (same link source). Texture sampling + transform feedback may accumulate more error.

| Check | Method |
|-------|--------|
| Compare WebGL2 vs WebGPU raw rim with **identical CPU-generated links** (bypass both filter paths) | Force both to use CPU `buildAnnualConeLinks` upload |
| Add `precision highp` enforcement in WebGL2 shaders | Already present |

---

## Verification Test Matrix

| Test ID | Description | Profile | Expected Result |
|---------|-------------|---------|-----------------|
| V1 | Dump `terrestrialLinks` + `cityLinkRanges` from WebGPU `filterOutputs` and CPU `buildAnnualConeLinks` for y2000, city 0 | WebGPU vs CPU | Identical link counts, azimuths within 1 ulp, alphas identical |
| V2 | Dump WebGL2 `cityLinksTexture` via `readPixels` and compare to CPU `buildAnnualConeLinks` | WebGL2 vs CPU | Identical |
| V3 | Force WebGPU raw cones to use CPU `buildAnnualConeLinks` (bypass GPU filter) — set `useGpuFilter=false` | WebGPU | Kernel parity should become 0% (like WebGL2) |
| V4 | Force WebGL2 to use CPU `buildAnnualLinks` links (float64 atan2) — compare raw rim to CPU oracle | WebGL2 | Should match CPU oracle (0% kernel parity) |
| V5 | Compare WebGL2 `outputBuffer` (Pass A TF) directly to CPU `computeFusedConesFromGpuBuffers` Pass A output | WebGL2 vs CPU | Bit-exact (or <1m) |
| V6 | Add debug sentinel values in `phase_values` buffer to detect uninitialized reads | WebGPU filter | No -1.0 alphas in output |

---

## CPU Oracle Alignment Plan (Fix Root Cause)

**Goal:** Make CPU oracle use **same link source** as GPU (phase azimuths) for true kernel parity.

### Steps:
1. **Modify `computeFusedConesReference`** to accept optional pre-computed `ConeLinks` instead of always calling `buildAnnualLinks`.
2. **In parity benchmark**, pass `gpuLinks` (from `buildAnnualConeLinks(phase)`) to CPU oracle for kernel parity test.
3. **For production CPU path**, keep `buildAnnualLinks` (float64 atan2 is reference).
4. **Result:** All three profiles (CPU oracle with GPU links, WebGL2, WebGPU) use identical `ConeLinks` → true kernel parity test.

### Code changes:
```typescript
// fused-cones-reference.ts
export function computeFusedConesReference(options: FusedConesReferenceOptions & { 
    precomputedLinks?: ConeLinks  // NEW: optional override
}): Float32Array {
    const { terrestrialLinks, cityLinkRanges } = options.precomputedLinks 
        ? options.precomputedLinks 
        : buildAnnualLinks(options, cityCount);
    // ... rest unchanged
}
```

### Parity benchmark update:
```typescript
// phase2-engine.ts kernel parity test
const cpuSameLinks = computeFusedConesReference({
    ...,
    precomputedLinks: gpuLinks,  // Use GPU links
});
```

---

## Priority Order

1. **V3** — Disable WebGPU GPU filter, use CPU links → should fix WebGPU kernel parity to 0%
2. **V1** — Dump and diff link sets to confirm filter divergence
3. **V5** — Direct WebGL2 TF buffer vs CPU Pass A → confirm texture path adds error
4. **CPU oracle alignment** — Implement `precomputedLinks` option for true parity
5. **H1/H2** — If V1/V3/V5 pass, format/corruption hypotheses are falsified