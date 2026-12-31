/**
 * @module src/compute/generators/temporal-differential/generator
 * CPU generator for `REQ-GEN-034` (`temporal-differential`):
 * computes `deltaT = T(y2) - T(y1)` accessibility differentials with RGB
 * color mapping and detects slow cities bypassed under fast corridors
 * (tunnel effect, e.g. Bonn under Koln).
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeTemporalDifferential`. */
export interface TemporalDifferentialInput {
  readonly travelTimeYear1Seconds: Float32Array;
  readonly travelTimeYear2Seconds: Float32Array;
}

/** Output of `computeTemporalDifferential`. */
export interface TemporalDifferentialResult {
  readonly deltaTSeconds: Float32Array;
  readonly relativeGain: Float32Array;
  readonly deltaColorsRgb: Float32Array;
}

/** Input payload for `detectTunnelEffectCities`. */
export interface TunnelEffectInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
  readonly maxBypassDistanceMeters?: number;
  readonly minAlphaDiffRad?: number;
  readonly earthRadiusMeters?: number;
}

/** Detected tunnel-effect city bypassed by a faster neighbor corridor. */
export interface TunnelEffectCity {
  readonly cityIndex: number;
  readonly bypassingNeighborIndex: number;
  readonly distanceMeters: number;
  readonly alphaDiffRad: number;
}

/**
 * Computes `deltaT = T(y2) - T(y1)` and green/red accessibility RGB colors.
 */
export function computeTemporalDifferential(
  input: TemporalDifferentialInput,
): TemporalDifferentialResult {
  const C = Math.min(
    input.travelTimeYear1Seconds.length,
    input.travelTimeYear2Seconds.length,
  );
  const deltaTSeconds = new Float32Array(C);
  const relativeGain = new Float32Array(C);
  const deltaColorsRgb = new Float32Array(C * 3);

  let maxAbsDelta = 1;
  for (let c = 0; c < C; c += 1) {
    const t1 = input.travelTimeYear1Seconds[c];
    const t2 = input.travelTimeYear2Seconds[c];
    if (Number.isFinite(t1) && Number.isFinite(t2)) {
      const dt = t2 - t1;
      deltaTSeconds[c] = dt;
      relativeGain[c] = t1 > 1e-6 ? -dt / t1 : 0;
      if (Math.abs(dt) > maxAbsDelta) maxAbsDelta = Math.abs(dt);
    }
  }

  for (let c = 0; c < C; c += 1) {
    const norm = Math.max(
      -1,
      Math.min(1, deltaTSeconds[c] / Math.max(1, maxAbsDelta)),
    );
    if (norm < 0) {
      // Accessibility improved (T2 < T1) -> green
      const g = -norm;
      deltaColorsRgb[c * 3 + 0] = 0.2 * (1 - g);
      deltaColorsRgb[c * 3 + 1] = 0.4 + 0.55 * g;
      deltaColorsRgb[c * 3 + 2] = 0.2 * (1 - g);
    } else if (norm > 0) {
      // Accessibility worsened (T2 > T1) -> red
      deltaColorsRgb[c * 3 + 0] = 0.4 + 0.55 * norm;
      deltaColorsRgb[c * 3 + 1] = 0.2 * (1 - norm);
      deltaColorsRgb[c * 3 + 2] = 0.2 * (1 - norm);
    } else {
      deltaColorsRgb[c * 3 + 0] = 0.6;
      deltaColorsRgb[c * 3 + 1] = 0.6;
      deltaColorsRgb[c * 3 + 2] = 0.6;
    }
  }

  return { deltaTSeconds, relativeGain, deltaColorsRgb };
}

/**
 * Detects slow cities engulfed/bypassed by a faster neighbor corridor
 * (tunnel effect, e.g. Bonn under Koln).
 */
export function detectTunnelEffectCities(
  input: TunnelEffectInput,
): TunnelEffectCity[] {
  const C = input.cityCount;
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const maxDist = input.maxBypassDistanceMeters ?? 120_000;
  const minAlphaDiff = input.minAlphaDiffRad ?? 0.25;
  const kMax = Math.min(
    Math.max(0, input.kSelectedNeighbor),
    input.neighborLimit,
  );
  const results: TunnelEffectCity[] = [];
  if (C < 2 || N <= 0 || kMax === 0) return results;

  for (let c = 0; c < C; c += 1) {
    const selfAlpha = input.coneAlphaByRay[c * N] ?? 0;
    const cx = input.cityNedToEcef[c * 16 + 12];
    const cy = input.cityNedToEcef[c * 16 + 13];
    const cz = input.cityNedToEcef[c * 16 + 14];
    const cLen = Math.hypot(cx, cy, cz) || 1;

    let bestNb = -1;
    let bestDiff = 0;
    let bestDist = 0;

    for (let k = 0; k < kMax; k += 1) {
      const nb = input.knnSelectedBySector[c * input.neighborLimit + k];
      if (nb < 0 || nb >= C || nb === c) continue;
      const nbAlpha = input.coneAlphaByRay[nb * N] ?? 0;
      const diff = selfAlpha - nbAlpha;
      if (diff < minAlphaDiff) continue;

      const nx = input.cityNedToEcef[nb * 16 + 12];
      const ny = input.cityNedToEcef[nb * 16 + 13];
      const nz = input.cityNedToEcef[nb * 16 + 14];
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const dot = Math.max(
        -1,
        Math.min(1, (cx * nx + cy * ny + cz * nz) / (cLen * nLen)),
      );
      const dist = Math.acos(dot) * R;
      if (dist <= maxDist && diff > bestDiff) {
        bestDiff = diff;
        bestNb = nb;
        bestDist = dist;
      }
    }

    if (bestNb >= 0) {
      results.push({
        cityIndex: c,
        bypassingNeighborIndex: bestNb,
        distanceMeters: bestDist,
        alphaDiffRad: bestDiff,
      });
    }
  }

  return results;
}
