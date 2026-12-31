/**
 * @module src/compute/generators/cone-intersections-o7/generator
 * CPU/oracle implementation for `cone-intersections-o7` (`REQ-GEN-016`):
 * exact 2D horizontal-disk (`r_2d <= L`) `[tEnter, tExit]` azimuth-arc
 * culling in neighbor local NED (`cross2d`-oriented), guaranteeing exact parity
 * with `cone-intersections-exhaustive` even for irregular `alpha` (`0..89.8 deg`).
 */

import {
  type ConeIntersectionsInput,
  type ConeIntersectionsResult,
  mollerTrumboreIntersect,
} from "../cone-intersections-exhaustive/generator.js";
import { normalizeAzimuth2Pi } from "../cone-length-knn-base/generator.js";

const TWO_PI = Math.PI * 2;

/**
 * Computes cone-to-cone intersection distances `tConesMeters[C * N]` using
 * exact 2D horizontal-disk `[tEnter, tExit]` azimuth-arc culling per neighbor.
 */
export function computeConeIntersectionsO7(
  input: ConeIntersectionsInput,
): ConeIntersectionsResult {
  const N = input.azimuthSampleCount;
  const tConesMeters = new Float32Array(input.cityCount * N);
  tConesMeters.fill(Number.POSITIVE_INFINITY);

  const kMax = Math.min(
    Math.max(0, input.kSelectedNeighbor),
    input.neighborLimit,
  );
  if (kMax === 0 || input.cityCount < 2 || N <= 0) {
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
        const nbx = input.cityNedToEcef[nbMat + 0];
        const nby = input.cityNedToEcef[nbMat + 1];
        const nbz = input.cityNedToEcef[nbMat + 2];
        const ebx = input.cityNedToEcef[nbMat + 4];
        const eby = input.cityNedToEcef[nbMat + 5];
        const ebz = input.cityNedToEcef[nbMat + 6];

        // Neighbor cone bounding disk radius L in local horizontal (N_nb, E_nb) plane
        const r0Idx = nb * N * 4;
        const coneL = Math.hypot(
          input.rawConeRimEcef[r0Idx + 0] - v0x,
          input.rawConeRimEcef[r0Idx + 1] - v0y,
          input.rawConeRimEcef[r0Idx + 2] - v0z,
        );
        const l2 = coneL * coneL * 1.0001;

        const wX = ox - v0x;
        const wY = oy - v0y;
        const wZ = oz - v0z;
        if (
          input.ignoreSteeperEngulfed &&
          input.coneAlphaByRay &&
          input.coneAlphaByRay[rayIdx] <= 1e-4
        ) {
          const dDotW = -(dx * wX + dy * wY + dz * wZ);
          if (dDotW > 1e-6) {
            const tVor = (0.5 * (wX * wX + wY * wY + wZ * wZ)) / dDotW;
            if (tVor < bestT) {
              bestT = tVor;
            }
          }
          continue;
        }
        const wN = wX * nbx + wY * nby + wZ * nbz;
        const wE = wX * ebx + wY * eby + wZ * ebz;
        const dN = dx * nbx + dy * nby + dz * nbz;
        const dE = dx * ebx + dy * eby + dz * ebz;

        const a2 = dN * dN + dE * dE;
        const b2 = 2 * (wN * dN + wE * dE);
        const c2 = wN * wN + wE * wE - l2;

        let tEnter = 0;
        let tExit = coneL;
        if (a2 > 1e-12) {
          const disc = b2 * b2 - 4 * a2 * c2;
          if (disc < 0) {
            continue;
          }
          const sqrtD = Math.sqrt(disc);
          tEnter = Math.max(0, (-b2 - sqrtD) / (2 * a2));
          tExit = Math.min(coneL, (-b2 + sqrtD) / (2 * a2));
          if (tExit < tEnter) {
            continue;
          }
        }

        const aN = wN + tEnter * dN;
        const aE = wE + tEnter * dE;
        const bN = wN + tExit * dN;
        const bE = wE + tExit * dE;
        const phiA = normalizeAzimuth2Pi(Math.atan2(aE, aN));
        const phiB = normalizeAzimuth2Pi(Math.atan2(bE, bN));
        const fA = Math.floor((phiA * N) / TWO_PI) % N;
        const fB = Math.floor((phiB * N) / TWO_PI) % N;

        const cross2d = aN * bE - aE * bN;
        let startF: number;
        let span: number;
        if (cross2d >= 0) {
          startF = (fA - 1 + N) % N;
          span = Math.min(N, ((fB - fA + N) % N) + 3);
        } else {
          startF = (fB - 1 + N) % N;
          span = Math.min(N, ((fA - fB + N) % N) + 3);
        }

        for (let step = 0; step < span; step += 1) {
          const f = (startF + step) % N;
          if (input.ignoreSteeperEngulfed && input.coneAlphaByRay) {
            const selfAlpha = input.coneAlphaByRay[rayIdx];
            const nbAlpha = input.coneAlphaByRay[nb * N + f];
            // Skip steeper engulfed neighbors and skip flat 0-deg lids clipping steep cones
            // (handled by cone-flat-junction V-fold).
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
