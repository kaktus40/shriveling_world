/**
 * @module src/compute/generators/cone-fast-subclip/generator
 * CPU/oracle implementation for `cone-fast-subclip` (`REQ-GEN-032`):
 * clips fast-cone rim vertices that pass underneath a slower neighbor cone's
 * clipped footprint (e.g. Dresden/Berlin border) while preserving engulfed
 * bypasses where the fast cone continues beyond the slow cone's rim (Koln/Bonn).
 */

import { mollerTrumboreIntersect } from "../cone-intersections-exhaustive/generator.js";
import { normalizeAzimuth2Pi } from "../cone-length-knn-base/generator.js";

/** Input payload for `computeConeFastSubclip`. */
export interface ConeFastSubclipInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly coneFinalEcef: Float32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
}

/** Output of `computeConeFastSubclip`. */
export interface ConeFastSubclipResult {
  readonly coneFinalEcef: Float32Array;
  readonly clippedCount: number;
}

const TWO_PI = Math.PI * 2;

/**
 * Clips fast-cone rim vertices buried underneath slower neighbor cones.
 */
export function computeConeFastSubclip(
  input: ConeFastSubclipInput,
): ConeFastSubclipResult {
  const C = input.cityCount;
  const N = input.azimuthSampleCount;
  const outEcef = new Float32Array(input.coneFinalEcef);
  const kMax = Math.min(
    Math.max(0, input.kSelectedNeighbor),
    input.neighborLimit,
  );
  if (C < 2 || N <= 0 || kMax === 0) {
    return { coneFinalEcef: outEcef, clippedCount: 0 };
  }

  let clippedCount = 0;

  for (let c = 0; c < C; c += 1) {
    const matBase = c * 16;
    const ox = input.cityNedToEcef[matBase + 12];
    const oy = input.cityNedToEcef[matBase + 13];
    const oz = input.cityNedToEcef[matBase + 14];
    const knnBase = c * input.neighborLimit;

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      const selfAlpha = input.coneAlphaByRay[rayIdx];
      const rimBase = rayIdx * 4;
      const rx = input.coneFinalEcef[rimBase + 0];
      const ry = input.coneFinalEcef[rimBase + 1];
      const rz = input.coneFinalEcef[rimBase + 2];
      const dxRaw = rx - ox;
      const dyRaw = ry - oy;
      const dzRaw = rz - oz;
      const tRim = Math.hypot(dxRaw, dyRaw, dzRaw);
      if (tRim <= 1e-3) continue;
      const dx = dxRaw / tRim;
      const dy = dyRaw / tRim;
      const dz = dzRaw / tRim;

      let bestT = tRim;

      for (let k = 0; k < kMax; k += 1) {
        const nb = input.knnSelectedBySector[knnBase + k];
        if (nb < 0 || nb >= C || nb === c) continue;
        const nbAlpha = input.coneAlphaByRay[nb * N];
        if (nbAlpha <= selfAlpha + 1e-4) continue;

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
        const dbx = input.cityNedToEcef[nbMat + 8];
        const dby = input.cityNedToEcef[nbMat + 9];
        const dbz = input.cityNedToEcef[nbMat + 10];

        const wx = rx - v0x;
        const wy = ry - v0y;
        const wz = rz - v0z;
        const wN = wx * nbx + wy * nby + wz * nbz;
        const wE = wx * ebx + wy * eby + wz * ebz;
        const wD = wx * dbx + wy * dby + wz * dbz;
        const horizDist = Math.hypot(wN, wE);
        if (horizDist <= 1e-3) continue;

        const phi = normalizeAzimuth2Pi(Math.atan2(wE, wN));
        const fFloat = (phi * N) / TWO_PI;
        const f0 = Math.floor(fFloat) % N;
        const f1 = (f0 + 1) % N;
        const frac = fFloat - Math.floor(fFloat);

        const i0 = (nb * N + f0) * 4;
        const i1 = (nb * N + f1) * 4;
        const r0x = input.coneFinalEcef[i0 + 0] - v0x;
        const r0y = input.coneFinalEcef[i0 + 1] - v0y;
        const r0z = input.coneFinalEcef[i0 + 2] - v0z;
        const r1x = input.coneFinalEcef[i1 + 0] - v0x;
        const r1y = input.coneFinalEcef[i1 + 1] - v0y;
        const r1z = input.coneFinalEcef[i1 + 2] - v0z;
        const r0H = Math.hypot(
          r0x * nbx + r0y * nby + r0z * nbz,
          r0x * ebx + r0y * eby + r0z * ebz,
        );
        const r1H = Math.hypot(
          r1x * nbx + r1y * nby + r1z * nbz,
          r1x * ebx + r1y * eby + r1z * ebz,
        );
        const rimRadiusNb = r0H * (1 - frac) + r1H * frac;
        if (horizDist > rimRadiusNb * 1.001) continue;

        const coneDepthNb = horizDist * Math.tan(Math.min(1.569, nbAlpha));
        if (wD <= coneDepthNb + 1.0) continue;

        const oRelX = ox - v0x;
        const oRelY = oy - v0y;
        const oRelZ = oz - v0z;
        const oN = oRelX * nbx + oRelY * nby + oRelZ * nbz;
        const oE = oRelX * ebx + oRelY * eby + oRelZ * ebz;
        const dN = dx * nbx + dy * nby + dz * nbz;
        const dE = dx * ebx + dy * eby + dz * ebz;
        const lMax = Math.max(rimRadiusNb, Math.hypot(oN, oE) * 0.01) * 1.05;
        const a2 = dN * dN + dE * dE;
        const b2 = 2 * (oN * dN + oE * dE);
        const c2 = oN * oN + oE * oE - lMax * lMax;
        let tEnter = 0;
        let tExit = tRim;
        if (a2 > 1e-12) {
          const disc = b2 * b2 - 4 * a2 * c2;
          if (disc < 0) continue;
          const sqrtD = Math.sqrt(disc);
          tEnter = Math.max(0, (-b2 - sqrtD) / (2 * a2));
          tExit = Math.min(tRim, (-b2 + sqrtD) / (2 * a2));
          if (tExit < tEnter) continue;
        }
        const aN = oN + tEnter * dN;
        const aE = oE + tEnter * dE;
        const bN = oN + tExit * dN;
        const bE = oE + tExit * dE;
        const fA =
          Math.floor((normalizeAzimuth2Pi(Math.atan2(aE, aN)) * N) / TWO_PI) %
          N;
        const fB =
          Math.floor((normalizeAzimuth2Pi(Math.atan2(bE, bN)) * N) / TWO_PI) %
          N;
        const cross2d = aN * bE - aE * bN;
        const startF = cross2d >= 0 ? (fA - 1 + N) % N : (fB - 1 + N) % N;
        const span =
          cross2d >= 0
            ? Math.min(N, ((fB - fA + N) % N) + 3)
            : Math.min(N, ((fA - fB + N) % N) + 3);

        for (let step = 0; step < span; step += 1) {
          const f = (startF + step) % N;
          const fa = (nb * N + f) * 4;
          const fb = (nb * N + ((f + 1) % N)) * 4;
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
            input.coneFinalEcef[fa + 0],
            input.coneFinalEcef[fa + 1],
            input.coneFinalEcef[fa + 2],
            input.coneFinalEcef[fb + 0],
            input.coneFinalEcef[fb + 1],
            input.coneFinalEcef[fb + 2],
          );
          if (t < bestT) {
            bestT = t;
          }
        }
      }

      if (bestT < tRim - 1e-2) {
        outEcef[rimBase + 0] = ox + bestT * dx;
        outEcef[rimBase + 1] = oy + bestT * dy;
        outEcef[rimBase + 2] = oz + bestT * dz;
        clippedCount += 1;
      }
    }
  }

  return { coneFinalEcef: outEcef, clippedCount };
}
