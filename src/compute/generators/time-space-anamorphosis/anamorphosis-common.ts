/**
 * @module src/compute/generators/time-space-anamorphosis/anamorphosis-common
 * Shared spherical geometry, matrix blending, and directional GTS `alpha'(i, theta)`
 * helpers used by both `time-space-anamorphosis` (MDS) and
 * `time-space-anamorphosis-azimuthal`.
 */

import { buildStaticCityMatrices } from "../static-city-matrices/generator.js";

export const MIN_COS_ALPHA = Math.cos((89.8 * Math.PI) / 180);
const TWO_PI = Math.PI * 2;

export interface LinkSample {
  readonly neighbor: number;
  readonly azRad: number;
  readonly origDistMeters: number;
  readonly newDistMeters: number;
  readonly origAlphaRad: number;
  readonly newAlphaRad: number;
}

/** Normalizes an azimuth angle in radians to `[0, 2*pi)`. */
export function normalizeAzimuth(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/** Builds unit ECEF direction vectors (`C * 3`) from NED->ECEF city matrices. */
export function buildUnitDirsFromMatrices(
  cityCount: number,
  matrices: Float64Array | Float32Array,
): Float64Array {
  const dirs = new Float64Array(cityCount * 3);
  for (let c = 0; c < cityCount; c += 1) {
    const sx = matrices[c * 16 + 12];
    const sy = matrices[c * 16 + 13];
    const sz = matrices[c * 16 + 14];
    const len = Math.hypot(sx, sy, sz) || 1;
    dirs[c * 3 + 0] = sx / len;
    dirs[c * 3 + 1] = sy / len;
    dirs[c * 3 + 2] = sz / len;
  }
  return dirs;
}

/**
 * Blends `origDirs` and `curDirs` by `lambda in [0, 1]`, computes displacements,
 * and rebuilds NED->ECEF matrices while keeping pinned cities exact.
 */
export function blendDirectionsAndRebuildMatrices(
  cityCount: number,
  origDirs: Float64Array,
  curDirs: Float64Array,
  origMatrices: Float64Array,
  pinnedMask: Uint8Array,
  lambda: number,
  earthRadiusMeters: number,
): {
  readonly deformedCityNedToEcef: Float64Array;
  readonly blendedLonLat: Float32Array;
  readonly cityDisplacementMeters: Float32Array;
  readonly movedCityCount: number;
  readonly maxDisplacementMeters: number;
} {
  const blendedLonLat = new Float32Array(cityCount * 2);
  const cityDisplacementMeters = new Float32Array(cityCount);
  let movedCityCount = 0;
  let maxDisplacementMeters = 0;

  for (let c = 0; c < cityCount; c += 1) {
    const ox = origDirs[c * 3 + 0];
    const oy = origDirs[c * 3 + 1];
    const oz = origDirs[c * 3 + 2];
    const bx = ox + lambda * (curDirs[c * 3 + 0] - ox);
    const by = oy + lambda * (curDirs[c * 3 + 1] - oy);
    const bz = oz + lambda * (curDirs[c * 3 + 2] - oz);
    const bLen = Math.hypot(bx, by, bz) || 1;
    const ux = bx / bLen;
    const uy = by / bLen;
    const uz = bz / bLen;

    const dot = Math.max(-1, Math.min(1, ox * ux + oy * uy + oz * uz));
    const disp = Math.acos(dot) * earthRadiusMeters;
    cityDisplacementMeters[c] = disp;
    if (disp > 1) {
      movedCityCount += 1;
      if (disp > maxDisplacementMeters) maxDisplacementMeters = disp;
    }
    blendedLonLat[c * 2 + 0] = Math.atan2(uy, ux);
    blendedLonLat[c * 2 + 1] = Math.asin(Math.max(-1, Math.min(1, uz)));
  }

  const deformedCityNedToEcef = buildStaticCityMatrices(
    blendedLonLat,
    earthRadiusMeters,
  );
  for (let c = 0; c < cityCount; c += 1) {
    if (pinnedMask[c] === 1) {
      cityDisplacementMeters[c] = 0;
      deformedCityNedToEcef.set(
        origMatrices.subarray(c * 16, c * 16 + 16),
        c * 16,
      );
    }
  }

  return {
    deformedCityNedToEcef,
    blendedLonLat,
    cityDisplacementMeters,
    movedCityCount,
    maxDisplacementMeters,
  };
}

/**
 * Evaluates smoothstepped directional `alpha'(cityIndex, azimuthRad)` from sorted
 * per-city `LinkSample` arrays.
 */
export function evaluateDirectionalAlpha(
  linkSamples: readonly LinkSample[][],
  cityIndex: number,
  azimuthRad: number,
  fallbackAlpha: number,
): number {
  const samples = linkSamples[cityIndex];
  if (!samples || samples.length === 0) return fallbackAlpha;
  if (samples.length === 1) return samples[0].newAlphaRad;
  const az = normalizeAzimuth(azimuthRad);
  let inf = samples[samples.length - 1];
  let sup = samples[0];
  for (let k = 0; k < samples.length; k += 1) {
    if (samples[k].azRad <= az) inf = samples[k];
    if (samples[k].azRad > az) {
      sup = samples[k];
      break;
    }
  }
  const span = normalizeAzimuth(sup.azRad - inf.azRad);
  if (span < 1e-6) return inf.newAlphaRad;
  const t = normalizeAzimuth(az - inf.azRad) / span;
  const s = t * t * (3 - 2 * t);
  return inf.newAlphaRad + s * (sup.newAlphaRad - inf.newAlphaRad);
}
