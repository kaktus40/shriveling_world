/**
 * @module src/compute/generators/country-extrusion/generator
 * Stage 1 of `REQ-GEN-022` (`country-extrusion`):
 * applies `extrusion` height in meters to top vertices (`isExtruded > 0.5`)
 * and emits `countryExtrudedLonLat` (`vec4<f32>`: `[lonRad, latRad, heightMeters, isExtruded]`).
 * Country UVs are computed once in `country-tessellation` and never modified here.
 */

/** Input payload for `computeCountryExtrusion`. */
export interface CountryExtrusionInput {
  readonly vertexCount?: number;
  /** Packed `[lonRad, latRad, baseHeightMeters, isExtruded]` (`vec4<f32>`). */
  readonly countryInputVertices?: Float32Array;
  /** Optional unit-ECEF `CountryMeshTopology.vertices` (`Float64Array`, stride 3). */
  readonly topologyVertices?: Float64Array;
  /** Extrusion height in meters for vertices with `isExtruded > 0.5`. */
  readonly extrusion: number;
}

/** Output of `computeCountryExtrusion`. */
export interface CountryExtrusionResult {
  readonly vertexCount: number;
  readonly countryExtrudedLonLat: Float32Array;
}

/**
 * Converts unit-ECEF `topologyVertices` to `[lonRad, latRad, 0, 1]` packed `vec4<f32>`.
 */
export function packTopologyVerticesToLonLat(
  topologyVertices: Float64Array,
): Float32Array {
  const vertexCount = Math.floor(topologyVertices.length / 3);
  const packed = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i += 1) {
    const ux = topologyVertices[i * 3 + 0];
    const uy = topologyVertices[i * 3 + 1];
    const uz = topologyVertices[i * 3 + 2];
    const lon = Math.atan2(uy, ux);
    const lat = Math.asin(Math.max(-1, Math.min(1, uz)));
    packed[i * 4 + 0] = lon;
    packed[i * 4 + 1] = lat;
    packed[i * 4 + 2] = 0;
    packed[i * 4 + 3] = 1;
  }
  return packed;
}

/**
 * Applies `extrusion` to `countryInputVertices` (or `topologyVertices`).
 */
export function computeCountryExtrusion(
  input: CountryExtrusionInput,
): CountryExtrusionResult {
  const src =
    input.countryInputVertices ??
    (input.topologyVertices
      ? packTopologyVerticesToLonLat(input.topologyVertices)
      : new Float32Array(0));
  const vertexCount = input.vertexCount ?? Math.floor(src.length / 4);
  const countryExtrudedLonLat = new Float32Array(vertexCount * 4);

  for (let i = 0; i < vertexCount; i += 1) {
    const base = i * 4;
    const lon = src[base + 0];
    const lat = src[base + 1];
    const baseH = src[base + 2];
    const isExtruded = src[base + 3];
    countryExtrudedLonLat[base + 0] = lon;
    countryExtrudedLonLat[base + 1] = lat;
    countryExtrudedLonLat[base + 2] =
      baseH + (isExtruded > 0.5 ? input.extrusion : 0.0);
    countryExtrudedLonLat[base + 3] = isExtruded;
  }

  return {
    vertexCount,
    countryExtrudedLonLat,
  };
}
