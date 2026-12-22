/**
 * @module src/compute/generators/cone-topology/generator
 * Builds shared triangle indices (`coneIndexBuffer`) and base UVs (`coneBaseUv`)
 * for all city cones (`REQ-GEN-013`) in `topology` scope.
 */

/** Input payload for `buildConeTopology`. */
export interface ConeTopologyInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
}

/** Output of `buildConeTopology`. */
export interface ConeTopologyResult {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly coneIndexBuffer: Uint32Array;
  readonly coneBaseUv: Float32Array;
}

/**
 * Generates shared cone triangle index buffer (`C * N * 3`) and UV coordinates
 * (`C * (N + 1) * 2`) where vertex `0` of each city is its apex and `1..N` are rim points.
 */
export function buildConeTopology(
  input: ConeTopologyInput,
): ConeTopologyResult {
  const { cityCount, azimuthSampleCount } = input;
  const vertsPerCity = azimuthSampleCount + 1;
  const coneIndexBuffer = new Uint32Array(cityCount * azimuthSampleCount * 3);
  const coneBaseUv = new Float32Array(cityCount * vertsPerCity * 2);

  for (let c = 0; c < cityCount; c += 1) {
    const vBase = c * vertsPerCity;
    const iBase = c * azimuthSampleCount * 3;
    const uvBase = vBase * 2;

    coneBaseUv[uvBase + 0] = 0.5;
    coneBaseUv[uvBase + 1] = 0;

    for (let r = 0; r < azimuthSampleCount; r += 1) {
      const nextR = (r + 1) % azimuthSampleCount;
      const triOffset = iBase + r * 3;
      coneIndexBuffer[triOffset + 0] = vBase;
      coneIndexBuffer[triOffset + 1] = vBase + 1 + r;
      coneIndexBuffer[triOffset + 2] = vBase + 1 + nextR;

      const rUvOffset = uvBase + (1 + r) * 2;
      coneBaseUv[rUvOffset + 0] = r / azimuthSampleCount;
      coneBaseUv[rUvOffset + 1] = 1;
    }
  }

  return {
    cityCount,
    azimuthSampleCount,
    coneIndexBuffer,
    coneBaseUv,
  };
}
