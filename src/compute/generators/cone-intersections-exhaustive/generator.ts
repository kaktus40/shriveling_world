/**
 * @module src/compute/generators/cone-intersections-exhaustive/generator
 * CPU/oracle reference implementation for `cone-intersections-exhaustive` (`REQ-GEN-015`):
 * exhaustive Möller-Trumbore ray-triangle intersection against all faces of
 * the `kSelectedNeighbor` neighbor cones, plus canonical `mollerTrumboreIntersect` helper.
 */

/** Input payload for `computeConeIntersectionsExhaustive`. */
export interface ConeIntersectionsInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly rawConeRimEcef: Float32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
  readonly azimuthSampleCount: number;
  readonly coneAlphaByRay?: Float32Array;
  readonly ignoreSteeperEngulfed?: boolean;
}

/** Output of `computeConeIntersectionsExhaustive` and `cone-intersections-o7`. */
export interface ConeIntersectionsResult {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly tConesMeters: Float32Array;
}

const EPS = 1e-7;
const BARY_EPS = 1e-6;
const MIN_HIT_METERS = 1e-3;

/**
 * Canonical Möller-Trumbore ray-triangle intersection test.
 * Returns hit distance `t > 1e-3` in meters, or `Number.POSITIVE_INFINITY` on miss.
 */
export function mollerTrumboreIntersect(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  v0x: number,
  v0y: number,
  v0z: number,
  v1x: number,
  v1y: number,
  v1z: number,
  v2x: number,
  v2y: number,
  v2z: number,
): number {
  const e1x = v1x - v0x;
  const e1y = v1y - v0y;
  const e1z = v1z - v0z;
  const e2x = v2x - v0x;
  const e2y = v2y - v0y;
  const e2z = v2z - v0z;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) <= EPS) {
    return Number.POSITIVE_INFINITY;
  }

  const invDet = 1 / det;
  const tx = ox - v0x;
  const ty = oy - v0y;
  const tz = oz - v0z;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -BARY_EPS || u > 1 + BARY_EPS) {
    return Number.POSITIVE_INFINITY;
  }

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -BARY_EPS || u + v > 1 + BARY_EPS) {
    return Number.POSITIVE_INFINITY;
  }

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > MIN_HIT_METERS ? t : Number.POSITIVE_INFINITY;
}

/**
 * Computes exhaustive cone-to-cone intersection distances `tConesMeters[C * N]`.
 */
export function computeConeIntersectionsExhaustive(
  input: ConeIntersectionsInput,
): ConeIntersectionsResult {
  const N = input.azimuthSampleCount;
  const tConesMeters = new Float32Array(input.cityCount * N);
  tConesMeters.fill(Number.POSITIVE_INFINITY);

  const kMax = Math.min(
    Math.max(0, input.kSelectedNeighbor),
    input.neighborLimit,
  );
  if (kMax === 0 || input.cityCount < 2) {
    return {
      cityCount: input.cityCount,
      azimuthSampleCount: N,
      tConesMeters,
    };
  }

  for (let c = 0; c < input.cityCount; c += 1) {
    const matBase = c * 16;
    const ox = input.cityNedToEcef[matBase + 12];
    const oy = input.cityNedToEcef[matBase + 13];
    const oz = input.cityNedToEcef[matBase + 14];
    const knnBase = c * input.neighborLimit;

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      const rx = input.rawConeRimEcef[rayIdx * 4 + 0];
      const ry = input.rawConeRimEcef[rayIdx * 4 + 1];
      const rz = input.rawConeRimEcef[rayIdx * 4 + 2];
      const len = Math.hypot(rx - ox, ry - oy, rz - oz) || 1;
      const dx = (rx - ox) / len;
      const dy = (ry - oy) / len;
      const dz = (rz - oz) / len;

      let bestT = Number.POSITIVE_INFINITY;

      for (let k = 0; k < kMax; k += 1) {
        const nb = input.knnSelectedBySector[knnBase + k];
        if (nb < 0 || nb >= input.cityCount || nb === c) {
          continue;
        }
        const nbMat = nb * 16;
        const v0x = input.cityNedToEcef[nbMat + 12];
        const v0y = input.cityNedToEcef[nbMat + 13];
        const v0z = input.cityNedToEcef[nbMat + 14];
        if (
          input.ignoreSteeperEngulfed &&
          input.coneAlphaByRay &&
          input.coneAlphaByRay[rayIdx] <= 1e-4
        ) {
          const wX = ox - v0x;
          const wY = oy - v0y;
          const wZ = oz - v0z;
          const dDotW = -(dx * wX + dy * wY + dz * wZ);
          if (dDotW > 1e-6) {
            const tVor = (0.5 * (wX * wX + wY * wY + wZ * wZ)) / dDotW;
            if (tVor < bestT) {
              bestT = tVor;
            }
          }
          continue;
        }

        for (let f = 0; f < N; f += 1) {
          if (input.ignoreSteeperEngulfed && input.coneAlphaByRay) {
            const selfAlpha = input.coneAlphaByRay[rayIdx];
            const nbAlpha = input.coneAlphaByRay[nb * N + f];
            if (
              selfAlpha + 1e-4 < nbAlpha ||
              (nbAlpha <= 1e-4 && selfAlpha > 1e-4)
            ) {
              continue;
            }
          }
          const i1 = (nb * N + f) * 4;
          const i2 = (nb * N + ((f + 1) % N)) * 4;
          const t = mollerTrumboreIntersect(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            v0x,
            v0y,
            v0z,
            input.rawConeRimEcef[i1 + 0],
            input.rawConeRimEcef[i1 + 1],
            input.rawConeRimEcef[i1 + 2],
            input.rawConeRimEcef[i2 + 0],
            input.rawConeRimEcef[i2 + 1],
            input.rawConeRimEcef[i2 + 2],
          );
          if (t < bestT) {
            bestT = t;
          }
        }
      }

      tConesMeters[rayIdx] = bestT;
    }
  }

  return {
    cityCount: input.cityCount,
    azimuthSampleCount: N,
    tConesMeters,
  };
}
