/**
 * @module src/compute/generators/cone-flat-junction-dual-ring/generator
 * CPU/oracle generator for `cone-flat-junction-dual-ring` (`REQ-GEN-031`, Piste B):
 * builds a unified 2-ring cone mesh (`apex -> midRing -> outerRim`, `2*N + 1`
 * vertices per city) with zero separate strip geometry.
 *
 * - Normal sectors: `midRing = 0.5 * (apex + rim)`, `outerRim = rim`.
 * - Steep sectors facing a flat `0°` HST neighbor: `midRing` sits at `d/4`
 *   (valley bottom) and `outerRim` climbs back at slope `alpha` to `0` at `d/2`,
 *   fading smoothly (`cos^2(dPhi)`) so exterior slopes stay regular.
 */

import { computeConeFlatJunction } from "../cone-flat-junction/generator.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeConeFlatJunctionDualRing`. */
export interface ConeFlatJunctionDualRingInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly coneModeIndexByRay: Uint8Array;
  readonly coneFinalEcef: Float32Array;
  readonly coneUvs: Float32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeConeFlatJunctionDualRing`. */
export interface ConeFlatJunctionDualRingResult {
  readonly positionsEcef: Float32Array;
  readonly uvs: Float32Array;
  readonly modeIndexByVertex: Uint8Array;
  readonly indexBuffer: Uint32Array;
  readonly foldApplied: boolean;
}

/**
 * Builds the unified 2-ring (`apex + midRing + outerRim`) cone mesh with
 * GTS V-fold junctions toward flat `0°` cones.
 */
export function computeConeFlatJunctionDualRing(
  input: ConeFlatJunctionDualRingInput,
): ConeFlatJunctionDualRingResult {
  const C = input.cityCount;
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const strideVerts = 2 * N + 1;
  const positionsEcef = new Float32Array(C * strideVerts * 3);
  const uvs = new Float32Array(C * strideVerts * 2);
  const modeIndexByVertex = new Uint8Array(C * strideVerts);
  const indexBuffer = new Uint32Array(C * N * 3 * 3);

  // Reuse Piste A's valley + ridge computation for exact geometric parity
  const baseFold = computeConeFlatJunction({
    cityCount: C,
    azimuthSampleCount: N,
    cityNedToEcef: input.cityNedToEcef,
    coneAlphaByRay: input.coneAlphaByRay,
    coneFinalEcef: input.coneFinalEcef,
    knnSelectedBySector: input.knnSelectedBySector,
    neighborLimit: input.neighborLimit,
    kSelectedNeighbor: input.kSelectedNeighbor,
    earthRadiusMeters: R,
  });

  // Map folded cities' strip outer positions back to (c, r)
  const isFlatCity = new Uint8Array(C);
  for (let c = 0; c < C; c += 1) {
    if ((input.coneAlphaByRay[c * N] ?? 1) <= 1e-4) {
      isFlatCity[c] = 1;
    }
  }
  const kMax = Math.min(input.neighborLimit, input.kSelectedNeighbor);
  const hasFlatNeighbor = new Uint8Array(C);
  if (baseFold.foldApplied) {
    for (let c = 0; c < C; c += 1) {
      if (isFlatCity[c]) continue;
      for (let k = 0; k < kMax; k += 1) {
        const nb = input.knnSelectedBySector[c * input.neighborLimit + k];
        if (nb >= 0 && nb < C && isFlatCity[nb]) {
          hasFlatNeighbor[c] = 1;
          break;
        }
      }
    }
  }

  let stripCursor = 0;
  let idxWrite = 0;
  const twoPi = Math.PI * 2;
  for (let c = 0; c < C; c += 1) {
    const dstBase = c * strideVerts;
    const ax = input.cityNedToEcef[c * 16 + 12];
    const ay = input.cityNedToEcef[c * 16 + 13];
    const az = input.cityNedToEcef[c * 16 + 14];
    const aLen = Math.hypot(ax, ay, az) || 1;
    const aLon = Math.atan2(ay, ax);
    const aLat = Math.asin(Math.max(-1, Math.min(1, az / aLen)));
    positionsEcef[dstBase * 3 + 0] = ax;
    positionsEcef[dstBase * 3 + 1] = ay;
    positionsEcef[dstBase * 3 + 2] = az;
    uvs[dstBase * 2 + 0] = 0.5 + aLon / twoPi;
    uvs[dstBase * 2 + 1] = 0.5 - aLat / Math.PI;
    modeIndexByVertex[dstBase] = 255;

    const cityFolded = hasFlatNeighbor[c] === 1;
    for (let r = 0; r < N; r += 1) {
      const srcRim = c * N + r;
      const vx = baseFold.coneFinalEcef[srcRim * 4 + 0];
      const vy = baseFold.coneFinalEcef[srcRim * 4 + 1];
      const vz = baseFold.coneFinalEcef[srcRim * 4 + 2];
      const u = input.coneUvs[srcRim * 2 + 0];
      const v = input.coneUvs[srcRim * 2 + 1];
      const modeIdx = input.coneModeIndexByRay[c * N + r] ?? 255;

      const midVert = dstBase + 1 + r;
      const outVert = dstBase + 1 + N + r;

      if (cityFolded) {
        // Piste A strip stored [valley, outer] per ray for folded cities
        const stripOuterBase = (stripCursor * N * 2 + r * 2 + 1) * 3;
        positionsEcef[midVert * 3 + 0] = vx;
        positionsEcef[midVert * 3 + 1] = vy;
        positionsEcef[midVert * 3 + 2] = vz;
        positionsEcef[outVert * 3 + 0] =
          baseFold.junctionPositionsEcef[stripOuterBase + 0];
        positionsEcef[outVert * 3 + 1] =
          baseFold.junctionPositionsEcef[stripOuterBase + 1];
        positionsEcef[outVert * 3 + 2] =
          baseFold.junctionPositionsEcef[stripOuterBase + 2];
      } else {
        positionsEcef[midVert * 3 + 0] = 0.5 * (ax + vx);
        positionsEcef[midVert * 3 + 1] = 0.5 * (ay + vy);
        positionsEcef[midVert * 3 + 2] = 0.5 * (az + vz);
        positionsEcef[outVert * 3 + 0] = vx;
        positionsEcef[outVert * 3 + 1] = vy;
        positionsEcef[outVert * 3 + 2] = vz;
      }

      uvs[midVert * 2 + 0] = u;
      uvs[midVert * 2 + 1] = v * 0.5;
      uvs[outVert * 2 + 0] = u;
      uvs[outVert * 2 + 1] = v;
      modeIndexByVertex[midVert] = modeIdx;
      modeIndexByVertex[outVert] = modeIdx;
    }

    if (cityFolded) {
      stripCursor += 1;
    }

    for (let r = 0; r < N; r += 1) {
      const rNext = (r + 1) % N;
      const m0 = dstBase + 1 + r;
      const m1 = dstBase + 1 + rNext;
      const o0 = dstBase + 1 + N + r;
      const o1 = dstBase + 1 + N + rNext;
      // Inner triangle
      indexBuffer[idxWrite++] = dstBase;
      indexBuffer[idxWrite++] = m0;
      indexBuffer[idxWrite++] = m1;
      // Outer quad (2 triangles)
      indexBuffer[idxWrite++] = m0;
      indexBuffer[idxWrite++] = o0;
      indexBuffer[idxWrite++] = o1;
      indexBuffer[idxWrite++] = m0;
      indexBuffer[idxWrite++] = o1;
      indexBuffer[idxWrite++] = m1;
    }
  }

  return {
    positionsEcef,
    uvs,
    modeIndexByVertex,
    indexBuffer,
    foldApplied: baseFold.foldApplied,
  };
}
