/**
 * @module src/compute/generators/cone-flat-junction/generator
 * CPU generator for `cone-flat-junction` (`REQ-GEN-030`):
 * creates a GTS-preserving V-fold junction between a flat HST cone (`alpha ≈ 0`)
 * and a steep neighbor cone (`alpha > 0`).
 *
 * Along the geodesic of length `d` from the steep city toward the flat city:
 * - `[0, d/4]`: steep cone descends at its slope `alpha` to depth `(d/4)*tan(alpha)`
 * - `[d/4, d/2]`: ascending V-fold strip climbs back at the same slope `alpha` to altitude `0`
 * - away from the flat neighbor (`|dPhi| -> pi/2`), the fold fades smoothly so the
 *   outer cone stays regular all the way to the border.
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeConeFlatJunction`. */
export interface ConeFlatJunctionInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly coneFinalEcef: Float32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeConeFlatJunction`. */
export interface ConeFlatJunctionResult {
  readonly coneFinalEcef: Float32Array;
  readonly junctionPositionsEcef: Float32Array;
  readonly junctionIndices: Uint32Array;
  readonly foldApplied: boolean;
}

const FLAT_ALPHA_EPS = 1e-4;
const TWO_PI = Math.PI * 2;

/**
 * Applies the GTS V-fold junction between flat `0°` cones and steep neighbors.
 * Returns `coneFinalEcef` (with valley rims clamped at `d/4` toward flat neighbors)
 * plus an ascending `junctionPositionsEcef` / `junctionIndices` strip back to `0` at `d/2`.
 */
export function computeConeFlatJunction(
  input: ConeFlatJunctionInput,
): ConeFlatJunctionResult {
  const C = input.cityCount;
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const outEcef = new Float32Array(input.coneFinalEcef);

  if (C === 0 || N === 0 || input.kSelectedNeighbor <= 0) {
    return {
      coneFinalEcef: outEcef,
      junctionPositionsEcef: new Float32Array(0),
      junctionIndices: new Uint32Array(0),
      foldApplied: false,
    };
  }

  // Identify flat cities (representative alpha <= FLAT_ALPHA_EPS)
  const isFlatCity = new Uint8Array(C);
  let hasFlat = false;
  for (let c = 0; c < C; c += 1) {
    const a = input.coneAlphaByRay[c * N] ?? 1;
    if (a <= FLAT_ALPHA_EPS) {
      isFlatCity[c] = 1;
      hasFlat = true;
    }
  }
  if (!hasFlat) {
    return {
      coneFinalEcef: outEcef,
      junctionPositionsEcef: new Float32Array(0),
      junctionIndices: new Uint32Array(0),
      foldApplied: false,
    };
  }

  const kMax = Math.min(input.neighborLimit, input.kSelectedNeighbor);
  const stripPositions: number[] = [];
  const stripIndices: number[] = [];
  let foldApplied = false;

  for (let c = 0; c < C; c += 1) {
    if (isFlatCity[c]) continue;
    const mBase = c * 16;
    const cx = input.cityNedToEcef[mBase + 12];
    const cy = input.cityNedToEcef[mBase + 13];
    const cz = input.cityNedToEcef[mBase + 14];
    const cLen = Math.hypot(cx, cy, cz) || 1;
    const ux = cx / cLen;
    const uy = cy / cLen;
    const uz = cz / cLen;

    const nx = input.cityNedToEcef[mBase + 0];
    const ny = input.cityNedToEcef[mBase + 1];
    const nz = input.cityNedToEcef[mBase + 2];
    const ex = input.cityNedToEcef[mBase + 4];
    const ey = input.cityNedToEcef[mBase + 5];
    const ez = input.cityNedToEcef[mBase + 6];

    // Collect flat neighbors for city c
    const flatNbs: { phi: number; distMeters: number }[] = [];
    for (let k = 0; k < kMax; k += 1) {
      const nb = input.knnSelectedBySector[c * input.neighborLimit + k];
      if (nb < 0 || nb >= C || !isFlatCity[nb]) continue;
      const nbBase = nb * 16;
      const bx = input.cityNedToEcef[nbBase + 12];
      const by = input.cityNedToEcef[nbBase + 13];
      const bz = input.cityNedToEcef[nbBase + 14];
      const bLen = Math.hypot(bx, by, bz) || 1;
      const vx = bx / bLen;
      const vy = by / bLen;
      const vz = bz / bLen;
      const dot = Math.max(-1, Math.min(1, ux * vx + uy * vy + uz * vz));
      const psi = Math.acos(dot);
      if (psi <= 1e-6) continue;
      const tx = vx - dot * ux;
      const ty = vy - dot * uy;
      const tz = vz - dot * uz;
      const northComp = tx * nx + ty * ny + tz * nz;
      const eastComp = tx * ex + ty * ey + tz * ez;
      flatNbs.push({
        phi: Math.atan2(eastComp, northComp),
        distMeters: R * psi,
      });
    }
    if (flatNbs.length === 0) continue;
    foldApplied = true;

    const cityVertBase = c * (N + 1);
    const midOuterX = new Float32Array(N);
    const midOuterY = new Float32Array(N);
    const midOuterZ = new Float32Array(N);
    const rayWeight = new Float32Array(N);

    for (let r = 0; r < N; r += 1) {
      const theta = (r * TWO_PI) / N;
      const rimIdx = (cityVertBase + 1 + r) * 3;
      const rx = outEcef[rimIdx + 0];
      const ry = outEcef[rimIdx + 1];
      const rz = outEcef[rimIdx + 2];
      const dx = rx - cx;
      const dy = ry - cy;
      const dz = rz - cz;
      const rayLen = Math.hypot(dx, dy, dz) || 1;

      let bestWeight = 0;
      let bestValleyFrac = 1;
      let bestMidDist = rayLen;

      for (let f = 0; f < flatNbs.length; f += 1) {
        const nb = flatNbs[f];
        const dPhi = Math.atan2(
          Math.sin(theta - nb.phi),
          Math.cos(theta - nb.phi),
        );
        if (Math.abs(dPhi) >= Math.PI * 0.5) continue;
        const w = Math.cos(dPhi) * Math.cos(dPhi);
        const alpha = input.coneAlphaByRay[c * N + r] ?? Math.PI / 4;
        const cosA = Math.max(1e-3, Math.cos(alpha));
        const valleyRayLen = (nb.distMeters * 0.25) / cosA;
        if (valleyRayLen < rayLen) {
          const targetFrac = valleyRayLen / rayLen;
          const blendedFrac = 1 - w * (1 - targetFrac);
          if (w > bestWeight) {
            bestWeight = w;
            bestValleyFrac = blendedFrac;
            bestMidDist = nb.distMeters * 0.5;
          }
        }
      }

      rayWeight[r] = bestWeight;
      if (bestWeight > 1e-4) {
        const vx = cx + dx * bestValleyFrac;
        const vy = cy + dy * bestValleyFrac;
        const vz = cz + dz * bestValleyFrac;
        outEcef[rimIdx + 0] = vx;
        outEcef[rimIdx + 1] = vy;
        outEcef[rimIdx + 2] = vz;

        // Outer ridge at s = d/2 on the sphere (altitude 0), blended smoothly into rim at |dPhi| -> pi/2
        const dirH_x = nx * Math.cos(theta) + ex * Math.sin(theta);
        const dirH_y = ny * Math.cos(theta) + ey * Math.sin(theta);
        const dirH_z = nz * Math.cos(theta) + ez * Math.sin(theta);
        const psiMid = bestMidDist / R;
        const sx = (ux * Math.cos(psiMid) + dirH_x * Math.sin(psiMid)) * R;
        const sy = (uy * Math.cos(psiMid) + dirH_y * Math.sin(psiMid)) * R;
        const sz = (uz * Math.cos(psiMid) + dirH_z * Math.sin(psiMid)) * R;
        midOuterX[r] = vx + bestWeight * (sx - vx);
        midOuterY[r] = vy + bestWeight * (sy - vy);
        midOuterZ[r] = vz + bestWeight * (sz - vz);
      } else {
        midOuterX[r] = rx;
        midOuterY[r] = ry;
        midOuterZ[r] = rz;
      }
    }

    // Build ascending V-fold strip triangles for active rays
    const baseVertOffset = stripPositions.length / 3;
    for (let r = 0; r < N; r += 1) {
      const rimIdx = (cityVertBase + 1 + r) * 3;
      stripPositions.push(
        outEcef[rimIdx + 0],
        outEcef[rimIdx + 1],
        outEcef[rimIdx + 2],
      );
      stripPositions.push(midOuterX[r], midOuterY[r], midOuterZ[r]);
    }
    for (let r = 0; r < N; r += 1) {
      const rNext = (r + 1) % N;
      if (rayWeight[r] <= 1e-4 && rayWeight[rNext] <= 1e-4) continue;
      const v0 = baseVertOffset + r * 2;
      const m0 = v0 + 1;
      const v1 = baseVertOffset + rNext * 2;
      const m1 = v1 + 1;
      stripIndices.push(v0, m0, m1, v0, m1, v1);
    }
  }

  return {
    coneFinalEcef: outEcef,
    junctionPositionsEcef: new Float32Array(stripPositions),
    junctionIndices: new Uint32Array(stripIndices),
    foldApplied,
  };
}
