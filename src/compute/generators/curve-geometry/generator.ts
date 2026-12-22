/**
 * @module src/compute/generators/curve-geometry/generator
 * Stage 1 of `REQ-GEN-021` (`curve-geometry`):
 * compacts active curves (`h >= 0`) for the selected year and evaluates cubic
 * Bezier centerlines in ECEF using precomputed Bernstein weights.
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeCurveGeometry`. */
export interface CurveGeometryInput {
  readonly curveEdgeCount: number;
  readonly curveBaseControls: Float32Array;
  readonly curveHeightByEdgeYear: Float32Array;
  readonly yearCount: number;
  readonly yearIndex: number;
  readonly pointsPerCurve: number;
  readonly bernsteinWeights: Float32Array;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeCurveGeometry`. */
export interface CurveGeometryResult {
  readonly activeCurveCount: number;
  readonly pointsPerCurve: number;
  readonly curveCenterlineEcef: Float32Array;
}

/**
 * Evaluates active curve centerlines in ECEF (`activeCurveCount * pointsPerCurve * 4`).
 */
export function computeCurveGeometry(
  input: CurveGeometryInput,
): CurveGeometryResult {
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const P = input.pointsPerCurve;
  const activeIndices: number[] = [];

  for (let e = 0; e < input.curveEdgeCount; e += 1) {
    const h =
      input.curveHeightByEdgeYear[e * input.yearCount + input.yearIndex];
    if (h !== undefined && h >= 0) {
      activeIndices.push(e);
    }
  }

  const activeCurveCount = activeIndices.length;
  const curveCenterlineEcef = new Float32Array(activeCurveCount * P * 4);

  for (let ai = 0; ai < activeCurveCount; ai += 1) {
    const e = activeIndices[ai];
    const h =
      input.curveHeightByEdgeYear[e * input.yearCount + input.yearIndex];
    const rh = R + h;
    const cBase = e * 16;

    const ax = input.curveBaseControls[cBase + 0] * R;
    const ay = input.curveBaseControls[cBase + 1] * R;
    const az = input.curveBaseControls[cBase + 2] * R;
    const bx = input.curveBaseControls[cBase + 4] * R;
    const by = input.curveBaseControls[cBase + 5] * R;
    const bz = input.curveBaseControls[cBase + 6] * R;
    const px = input.curveBaseControls[cBase + 8] * rh;
    const py = input.curveBaseControls[cBase + 9] * rh;
    const pz = input.curveBaseControls[cBase + 10] * rh;
    const qx = input.curveBaseControls[cBase + 12] * rh;
    const qy = input.curveBaseControls[cBase + 13] * rh;
    const qz = input.curveBaseControls[cBase + 14] * rh;

    for (let s = 0; s < P; s += 1) {
      const wBase = s * 4;
      const b0 = input.bernsteinWeights[wBase + 0];
      const b1 = input.bernsteinWeights[wBase + 1];
      const b2 = input.bernsteinWeights[wBase + 2];
      const b3 = input.bernsteinWeights[wBase + 3];

      const outBase = (ai * P + s) * 4;
      curveCenterlineEcef[outBase + 0] = b0 * ax + b1 * px + b2 * qx + b3 * bx;
      curveCenterlineEcef[outBase + 1] = b0 * ay + b1 * py + b2 * qy + b3 * by;
      curveCenterlineEcef[outBase + 2] = b0 * az + b1 * pz + b2 * qz + b3 * bz;
      curveCenterlineEcef[outBase + 3] = 1;
    }
  }

  return {
    activeCurveCount,
    pointsPerCurve: P,
    curveCenterlineEcef,
  };
}
