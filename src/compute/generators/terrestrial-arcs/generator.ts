/**
 * @module src/compute/generators/terrestrial-arcs/generator
 * CPU generator for `terrestrial-arcs` (`REQ-GEN-025`):
 * builds deduplicated great-circle surface arcs in ECEF for active terrestrial
 * transport modes faster than `Road` (e.g. `Expressway`, `Train`, `HST`).
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeTerrestrialArcs`. */
export interface TerrestrialArcsInput {
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly edgeOriginIndexes: Uint32Array;
  readonly edgeDestIndexes: Uint32Array;
  readonly edgeModeDenseIndexes: Uint8Array;
  readonly edgeYearBegins: Int32Array;
  readonly edgeYearEnds: Int32Array;
  readonly modeTerrestrialFlags: Uint8Array;
  readonly roadDenseIndex: number;
  readonly year: number;
  readonly pointsPerCurve: number;
  readonly earthRadiusMeters?: number;
  readonly surfaceOffsetMeters?: number;
}

/** Output of `computeTerrestrialArcs`. */
export interface TerrestrialArcsResult {
  readonly activeTerrestrialArcCount: number;
  readonly pointsPerCurve: number;
  readonly terrestrialArcCenterlineEcef: Float32Array;
  readonly terrestrialArcModeDenseIndexes: Uint32Array;
}

/**
 * Evaluates deduplicated great-circle centerlines in ECEF for active
 * terrestrial edges faster than `Road` (`activeTerrestrialArcCount * pointsPerCurve * 4`).
 */
export function computeTerrestrialArcs(
  input: TerrestrialArcsInput,
): TerrestrialArcsResult {
  const edgeCount = input.edgeOriginIndexes.length;
  const pointsPerCurve = Math.max(2, input.pointsPerCurve);
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const radius = R + (input.surfaceOffsetMeters ?? 4_000);
  const denom = Math.max(1, pointsPerCurve - 1);

  const seen = new Set<string>();
  const selected: { a: number; b: number; mIdx: number }[] = [];

  for (let e = 0; e < edgeCount; e += 1) {
    const mIdx = input.edgeModeDenseIndexes[e];
    if (
      mIdx === input.roadDenseIndex ||
      input.modeTerrestrialFlags[mIdx] !== 1
    ) {
      continue;
    }
    if (
      input.year < input.edgeYearBegins[e] ||
      input.year > input.edgeYearEnds[e]
    ) {
      continue;
    }
    const o = input.edgeOriginIndexes[e];
    const d = input.edgeDestIndexes[e];
    if (o === d) continue;
    const a = Math.min(o, d);
    const b = Math.max(o, d);
    const key = `${a}:${b}:${mIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ a, b, mIdx });
  }

  const count = selected.length;
  const terrestrialArcCenterlineEcef = new Float32Array(
    count * pointsPerCurve * 4,
  );
  const terrestrialArcModeDenseIndexes = new Uint32Array(count);

  for (let i = 0; i < count; i += 1) {
    const { a, b, mIdx } = selected[i];
    terrestrialArcModeDenseIndexes[i] = mIdx;
    const ax = input.cityNedToEcef[a * 16 + 12];
    const ay = input.cityNedToEcef[a * 16 + 13];
    const az = input.cityNedToEcef[a * 16 + 14];
    const bx = input.cityNedToEcef[b * 16 + 12];
    const by = input.cityNedToEcef[b * 16 + 13];
    const bz = input.cityNedToEcef[b * 16 + 14];
    const aLen = Math.hypot(ax, ay, az) || 1;
    const bLen = Math.hypot(bx, by, bz) || 1;
    const ux = ax / aLen;
    const uy = ay / aLen;
    const uz = az / aLen;
    const vx = bx / bLen;
    const vy = by / bLen;
    const vz = bz / bLen;

    for (let s = 0; s < pointsPerCurve; s += 1) {
      const t = s / denom;
      const lx = ux + (vx - ux) * t;
      const ly = uy + (vy - uy) * t;
      const lz = uz + (vz - uz) * t;
      const lLen = Math.hypot(lx, ly, lz) || 1;
      const scale = radius / lLen;
      const outBase = (i * pointsPerCurve + s) * 4;
      terrestrialArcCenterlineEcef[outBase + 0] = lx * scale;
      terrestrialArcCenterlineEcef[outBase + 1] = ly * scale;
      terrestrialArcCenterlineEcef[outBase + 2] = lz * scale;
      terrestrialArcCenterlineEcef[outBase + 3] = 1;
    }
  }

  return {
    activeTerrestrialArcCount: count,
    pointsPerCurve,
    terrestrialArcCenterlineEcef,
    terrestrialArcModeDenseIndexes,
  };
}
