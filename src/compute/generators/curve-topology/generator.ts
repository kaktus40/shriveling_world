/**
 * @module src/compute/generators/curve-topology/generator
 * Builds `curveIndexBuffer` (for polyline/ribbon/tube) and precomputed cubic
 * Bernstein weights `bernsteinWeights` (`REQ-GEN-020`). Polylines require no UVs.
 */

import type { CurveRenderMode } from "../../../contracts/index.js";

/** Input payload for `buildCurveTopology`. */
export interface CurveTopologyInput {
  readonly maxCurves: number;
  readonly pointsPerCurve: number;
  readonly radialSegments: number;
  readonly curveRenderMode: CurveRenderMode;
}

/** Output of `buildCurveTopology`. */
export interface CurveTopologyResult {
  readonly maxCurves: number;
  readonly pointsPerCurve: number;
  readonly curveRenderMode: CurveRenderMode;
  readonly curveIndexBuffer: Uint32Array;
  readonly bernsteinWeights: Float32Array;
}

/**
 * Precomputes cubic Bernstein weights (`pointsPerCurve * 4`) and triangle/line indices.
 */
export function buildCurveTopology(
  input: CurveTopologyInput,
): CurveTopologyResult {
  const { maxCurves, pointsPerCurve, radialSegments, curveRenderMode } = input;
  const bernsteinWeights = new Float32Array(pointsPerCurve * 4);
  const denom = Math.max(1, pointsPerCurve - 1);

  for (let i = 0; i < pointsPerCurve; i += 1) {
    const t = i / denom;
    const omt = 1 - t;
    const base = i * 4;
    bernsteinWeights[base + 0] = omt * omt * omt;
    bernsteinWeights[base + 1] = 3 * omt * omt * t;
    bernsteinWeights[base + 2] = 3 * omt * t * t;
    bernsteinWeights[base + 3] = t * t * t;
  }

  let curveIndexBuffer: Uint32Array;
  const segs = Math.max(0, pointsPerCurve - 1);
  if (curveRenderMode === "polyline") {
    curveIndexBuffer = new Uint32Array(maxCurves * segs * 2);
    for (let c = 0; c < maxCurves; c += 1) {
      const vBase = c * pointsPerCurve;
      const iBase = c * segs * 2;
      for (let s = 0; s < segs; s += 1) {
        curveIndexBuffer[iBase + s * 2 + 0] = vBase + s;
        curveIndexBuffer[iBase + s * 2 + 1] = vBase + s + 1;
      }
    }
  } else if (curveRenderMode === "ribbon") {
    curveIndexBuffer = new Uint32Array(maxCurves * segs * 6);
    for (let c = 0; c < maxCurves; c += 1) {
      const vBase = c * pointsPerCurve * 2;
      const iBase = c * segs * 6;
      for (let s = 0; s < segs; s += 1) {
        const a = vBase + s * 2;
        const b = a + 1;
        const d = a + 2;
        const e = a + 3;
        const off = iBase + s * 6;
        curveIndexBuffer[off + 0] = a;
        curveIndexBuffer[off + 1] = d;
        curveIndexBuffer[off + 2] = b;
        curveIndexBuffer[off + 3] = b;
        curveIndexBuffer[off + 4] = d;
        curveIndexBuffer[off + 5] = e;
      }
    }
  } else {
    const rad = Math.max(3, radialSegments);
    curveIndexBuffer = new Uint32Array(maxCurves * segs * rad * 6);
    for (let c = 0; c < maxCurves; c += 1) {
      const vBase = c * pointsPerCurve * rad;
      const iBase = c * segs * rad * 6;
      for (let s = 0; s < segs; s += 1) {
        for (let r = 0; r < rad; r += 1) {
          const nr = (r + 1) % rad;
          const a = vBase + s * rad + r;
          const b = vBase + s * rad + nr;
          const d = vBase + (s + 1) * rad + r;
          const e = vBase + (s + 1) * rad + nr;
          const off = iBase + (s * rad + r) * 6;
          curveIndexBuffer[off + 0] = a;
          curveIndexBuffer[off + 1] = d;
          curveIndexBuffer[off + 2] = b;
          curveIndexBuffer[off + 3] = b;
          curveIndexBuffer[off + 4] = d;
          curveIndexBuffer[off + 5] = e;
        }
      }
    }
  }

  return {
    maxCurves,
    pointsPerCurve,
    curveRenderMode,
    curveIndexBuffer,
    bernsteinWeights,
  };
}
