/**
 * @module src/compute/generators/curve-height-precompute/generator
 * CPU/oracle implementation for `curve-height-precompute` (`REQ-GEN-019`):
 * solves cubic Bezier apex height `h` per `(curveEdge, year)` via 5-point
 * Gauss-Legendre arc-length quadrature and 50-iteration secant solver (`10 m` tol).
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeCurveHeightPrecompute`. */
export interface CurveHeightPrecomputeInput {
  readonly curveEdgeCount: number;
  readonly curveYearBegin: Int32Array;
  readonly curveYearEnd: Int32Array;
  readonly curveModeDenseIndexes: Uint32Array;
  readonly curveThetaRadians: Float32Array;
  readonly curveBaseControls: Float32Array;
  readonly annualGlobals: Float32Array;
  readonly modeSpeedMps: Float32Array;
  readonly modeCount: number;
  readonly firstYear: number;
  readonly lastYear: number;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeCurveHeightPrecompute`. */
export interface CurveHeightPrecomputeResult {
  readonly curveEdgeCount: number;
  readonly yearCount: number;
  readonly curveHeightByEdgeYear: Float32Array;
}

// 5-point Gauss-Legendre nodes and weights mapped to [0, 1]
const GL5_NODES = [
  0.5 * (1 - 0.906179845938664),
  0.5 * (1 - 0.5384693101056831),
  0.5,
  0.5 * (1 + 0.5384693101056831),
  0.5 * (1 + 0.906179845938664),
] as const;

const GL5_WEIGHTS = [
  0.5 * 0.2369268850561891,
  0.5 * 0.4786286704993665,
  0.5 * 0.5688888888888889,
  0.5 * 0.4786286704993665,
  0.5 * 0.2369268850561891,
] as const;

/**
 * Evaluates the arc length of a cubic Bezier curve `(A, P, Q, B)` on `[0, 1]`
 * using 5-point Gauss-Legendre quadrature.
 */
export function bezierArcLengthGauss5(
  ax: number,
  ay: number,
  az: number,
  px: number,
  py: number,
  pz: number,
  qx: number,
  qy: number,
  qz: number,
  bx: number,
  by: number,
  bz: number,
): number {
  let sum = 0;
  for (let i = 0; i < 5; i += 1) {
    const t = GL5_NODES[i];
    const omt = 1 - t;
    const c0 = 3 * omt * omt;
    const c1 = 6 * omt * t;
    const c2 = 3 * t * t;

    const dx = c0 * (px - ax) + c1 * (qx - px) + c2 * (bx - qx);
    const dy = c0 * (py - ay) + c1 * (qy - py) + c2 * (by - qy);
    const dz = c0 * (pz - az) + c1 * (qz - pz) + c2 * (bz - qz);
    sum += GL5_WEIGHTS[i] * Math.hypot(dx, dy, dz);
  }
  return sum;
}

/**
 * Precomputes `curveHeightByEdgeYear[edge * Y + yearIndex]`:
 * `-1` if inactive, `0` if `speedRatio <= 1`, otherwise solved within `10 m`.
 */
export function computeCurveHeightPrecompute(
  input: CurveHeightPrecomputeInput,
): CurveHeightPrecomputeResult {
  const yearCount = Math.max(0, input.lastYear - input.firstYear + 1);
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const curveHeightByEdgeYear = new Float32Array(
    input.curveEdgeCount * yearCount,
  );

  for (let e = 0; e < input.curveEdgeCount; e += 1) {
    const yBegin = input.curveYearBegin[e];
    const yEnd = input.curveYearEnd[e];
    const mIdx = input.curveModeDenseIndexes[e];
    const theta = input.curveThetaRadians[e];
    const dMeters = theta * R;
    const dKm = dMeters / 1000;

    const cBase = e * 16;
    const ax = input.curveBaseControls[cBase + 0] * R;
    const ay = input.curveBaseControls[cBase + 1] * R;
    const az = input.curveBaseControls[cBase + 2] * R;
    const bx = input.curveBaseControls[cBase + 4] * R;
    const by = input.curveBaseControls[cBase + 5] * R;
    const bz = input.curveBaseControls[cBase + 6] * R;
    const p0x = input.curveBaseControls[cBase + 8];
    const p0y = input.curveBaseControls[cBase + 9];
    const p0z = input.curveBaseControls[cBase + 10];
    const q0x = input.curveBaseControls[cBase + 12];
    const q0y = input.curveBaseControls[cBase + 13];
    const q0z = input.curveBaseControls[cBase + 14];

    const evalError = (h: number, targetLen: number): number => {
      const rh = R + h;
      const len = bezierArcLengthGauss5(
        ax,
        ay,
        az,
        p0x * rh,
        p0y * rh,
        p0z * rh,
        q0x * rh,
        q0y * rh,
        q0z * rh,
        bx,
        by,
        bz,
      );
      return len - targetLen;
    };

    for (let yi = 0; yi < yearCount; yi += 1) {
      const year = input.firstYear + yi;
      const outIdx = e * yearCount + yi;
      if (year < yBegin || year > yEnd) {
        curveHeightByEdgeYear[outIdx] = -1;
        continue;
      }

      const vMode = input.modeSpeedMps[yi * input.modeCount + mIdx];
      if (vMode === undefined || vMode < 0) {
        curveHeightByEdgeYear[outIdx] = -1;
        continue;
      }

      const vMax = input.annualGlobals[yi * 4 + 0];
      const vModel = dKm >= 2000 ? vMode : vMode * Math.max(1e-3, dKm / 2000);
      const speedRatio = (vMax * theta) / Math.max(1e-6, 2 * vModel);

      if (speedRatio <= 1) {
        curveHeightByEdgeYear[outIdx] = 0;
        continue;
      }

      const lTarget = dMeters * speedRatio;
      let h0 = 0;
      let f0 = evalError(h0, lTarget);
      if (Math.abs(f0) <= 10) {
        curveHeightByEdgeYear[outIdx] = h0;
        continue;
      }

      let h1 = dMeters * Math.max(1, speedRatio - 1) * 0.5;
      let f1 = evalError(h1, lTarget);
      for (let iter = 0; iter < 50; iter += 1) {
        if (Math.abs(f1) <= 10 || Math.abs(f1 - f0) <= 1e-6) {
          break;
        }
        const h2 = Math.max(0, h1 - (f1 * (h1 - h0)) / (f1 - f0));
        h0 = h1;
        f0 = f1;
        h1 = h2;
        f1 = evalError(h1, lTarget);
      }
      curveHeightByEdgeYear[outIdx] = h1;
    }
  }

  return {
    curveEdgeCount: input.curveEdgeCount,
    yearCount,
    curveHeightByEdgeYear,
  };
}
