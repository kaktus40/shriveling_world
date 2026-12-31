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
  readonly modeAlpha?: Float32Array;
  readonly modeCount?: number;
  readonly yearIndex?: number;
  readonly modeIsSmooth?: Uint8Array;
  readonly modeArcAbove?: Uint8Array;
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

    const dot = Math.max(-1, Math.min(1, ux * vx + uy * vy + uz * vz));
    const theta = Math.acos(dot);
    const alpha =
      input.modeAlpha &&
      input.modeCount !== undefined &&
      input.yearIndex !== undefined
        ? input.modeAlpha[input.yearIndex * input.modeCount + mIdx]
        : undefined;

    if (alpha !== undefined && alpha > 0 && Number.isFinite(alpha)) {
      const isSmooth = input.modeIsSmooth?.[mIdx] === 1;
      const isAbove = input.modeArcAbove?.[mIdx] === 1;
      const mx0 = ux + vx;
      const my0 = uy + vy;
      const mz0 = uz + vz;
      const mLen = Math.hypot(mx0, my0, mz0) || 1;
      const halfTheta = theta * 0.5;
      const smoothDepth = Math.min(R * 0.9, R * halfTheta * Math.tan(alpha));
      // Exact 3D cone-ray intersection radius at midpoint M:
      // r_M = R*cos(theta/2) + R*sin(theta/2)*tan(theta/2 - alpha) (below)
      // or +tan(theta/2 + alpha) (above, clamped away from pi/2).
      const signedAngle = isAbove
        ? Math.min(Math.PI * 0.49, halfTheta + alpha)
        : Math.max(-Math.PI * 0.49, halfTheta - alpha);
      const midR = Math.max(
        R * 0.1,
        R * Math.cos(halfTheta) +
          R * Math.sin(halfTheta) * Math.tan(signedAngle),
      );
      const mx = (mx0 / mLen) * midR;
      const my = (my0 / mLen) * midR;
      const mz = (mz0 / mLen) * midR;
      const sx0 = ux * R;
      const sy0 = uy * R;
      const sz0 = uz * R;
      const ex0 = vx * R;
      const ey0 = vy * R;
      const ez0 = vz * R;
      const sMid = Math.max(1, Math.floor((pointsPerCurve - 1) / 2));

      for (let s = 0; s < pointsPerCurve; s += 1) {
        const t = s / denom;
        const outBase = (i * pointsPerCurve + s) * 4;
        if (isSmooth) {
          const lx = ux + (vx - ux) * t;
          const ly = uy + (vy - uy) * t;
          const lz = uz + (vz - uz) * t;
          const lLen = Math.hypot(lx, ly, lz) || 1;
          const rSmooth = isAbove
            ? R + smoothDepth * Math.sin(Math.PI * t)
            : R - smoothDepth * Math.sin(Math.PI * t);
          const scale = rSmooth / lLen;
          terrestrialArcCenterlineEcef[outBase + 0] = lx * scale;
          terrestrialArcCenterlineEcef[outBase + 1] = ly * scale;
          terrestrialArcCenterlineEcef[outBase + 2] = lz * scale;
        } else if (s <= sMid) {
          const u = s / sMid;
          terrestrialArcCenterlineEcef[outBase + 0] = sx0 + (mx - sx0) * u;
          terrestrialArcCenterlineEcef[outBase + 1] = sy0 + (my - sy0) * u;
          terrestrialArcCenterlineEcef[outBase + 2] = sz0 + (mz - sz0) * u;
        } else {
          const u = (s - sMid) / Math.max(1, pointsPerCurve - 1 - sMid);
          terrestrialArcCenterlineEcef[outBase + 0] = mx + (ex0 - mx) * u;
          terrestrialArcCenterlineEcef[outBase + 1] = my + (ey0 - my) * u;
          terrestrialArcCenterlineEcef[outBase + 2] = mz + (ez0 - mz) * u;
        }
        terrestrialArcCenterlineEcef[outBase + 3] = 1;
      }
    } else {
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
  }

  return {
    activeTerrestrialArcCount: count,
    pointsPerCurve,
    terrestrialArcCenterlineEcef,
    terrestrialArcModeDenseIndexes,
  };
}
