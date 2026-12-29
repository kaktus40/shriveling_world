/**
 * @module src/compute/generators/cone-geometry/generator
 * Stage 1 of `REQ-GEN-017` (`cone-geometry`):
 * applies restriction mode (`raw`, `cones-only`, `countries-only`, `countries-and-cones`)
 * using `VI = R * sin(tPays) / cos(tPays - alpha)` to produce `coneFinalEcef` and `coneUvs`.
 */

import type { ConeRestrictionMode } from "../../../contracts/index.js";
import { sampleTpaysContinuous } from "../border-raycast-tpays/generator.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeConeGeometry`. */
export interface ConeGeometryInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly rawConeRimEcef: Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly tConesMeters?: Float32Array;
  readonly tPaysRadians: Float32Array;
  readonly coneRestrictionMode: ConeRestrictionMode;
  readonly azimuthSampleCount: number;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeConeGeometry`. */
export interface ConeGeometryResult {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly coneFinalEcef: Float32Array;
  readonly coneUvs: Float32Array;
}

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

/**
 * Computes restricted cone rim positions in ECEF and equirectangular UVs.
 */
export function computeConeGeometry(
  input: ConeGeometryInput,
): ConeGeometryResult {
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const coneFinalEcef = new Float32Array(input.cityCount * N * 4);
  const coneUvs = new Float32Array(input.cityCount * N * 2);

  for (let c = 0; c < input.cityCount; c += 1) {
    const matBase = c * 16;
    const sx = input.cityNedToEcef[matBase + 12];
    const sy = input.cityNedToEcef[matBase + 13];
    const sz = input.cityNedToEcef[matBase + 14];

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      const rx = input.rawConeRimEcef[rayIdx * 4 + 0];
      const ry = input.rawConeRimEcef[rayIdx * 4 + 1];
      const rz = input.rawConeRimEcef[rayIdx * 4 + 2];

      const dx = rx - sx;
      const dy = ry - sy;
      const dz = rz - sz;
      const tRaw = Math.hypot(dx, dy, dz) || 1;
      const ux = dx / tRaw;
      const uy = dy / tRaw;
      const uz = dz / tRaw;

      const alpha = input.coneAlphaByRay[rayIdx];
      const tPays = sampleTpaysContinuous(
        input.tPaysRadians,
        c,
        (r * TWO_PI) / N,
      );
      const vi =
        Number.isFinite(tPays) && tPays < HALF_PI + alpha
          ? (R * Math.sin(tPays)) / Math.cos(tPays - alpha)
          : Number.POSITIVE_INFINITY;
      const rawTCone = input.tConesMeters?.[rayIdx];
      const tCone =
        rawTCone !== undefined && Number.isFinite(rawTCone)
          ? rawTCone
          : Number.POSITIVE_INFINITY;

      let tEff = tRaw;
      if (input.coneRestrictionMode === "cones-only") {
        tEff = Math.min(tRaw, tCone);
      } else if (input.coneRestrictionMode === "countries-only") {
        tEff = Math.min(tRaw, vi);
      } else if (input.coneRestrictionMode === "countries-and-cones") {
        tEff = Math.min(tRaw, tCone, vi);
      }

      const fx = sx + ux * tEff;
      const fy = sy + uy * tEff;
      const fz = sz + uz * tEff;
      coneFinalEcef[rayIdx * 4 + 0] = fx;
      coneFinalEcef[rayIdx * 4 + 1] = fy;
      coneFinalEcef[rayIdx * 4 + 2] = fz;
      coneFinalEcef[rayIdx * 4 + 3] = 1;

      const fLen = Math.hypot(fx, fy, fz) || 1;
      const lon = Math.atan2(fy, fx);
      const lat = Math.asin(Math.max(-1, Math.min(1, fz / fLen)));
      coneUvs[rayIdx * 2 + 0] = 0.5 + lon / TWO_PI;
      coneUvs[rayIdx * 2 + 1] = 0.5 - lat / Math.PI;
    }
  }

  return {
    cityCount: input.cityCount,
    azimuthSampleCount: N,
    coneFinalEcef,
    coneUvs,
  };
}
