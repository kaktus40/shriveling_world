/**
 * @module src/compute/generators/curve-base-controls/generator
 * Computes static unit Bezier base controls `(A_unit, B_unit, P0_hat, Q0_hat)`
 * for all non-terrestrial curve edges (`REQ-GEN-018`).
 */

/** Input payload for `computeCurveBaseControls`. */
export interface CurveBaseControlsInput {
  readonly curveEdgeCount: number;
  readonly curveOriginIndexes: Int32Array;
  readonly curveDestIndexes: Int32Array;
  readonly cityNedToEcef: Float64Array | Float32Array;
}

/** Output of `computeCurveBaseControls`. */
export interface CurveBaseControlsResult {
  readonly curveEdgeCount: number;
  readonly curveBaseControls: Float32Array;
}

function normalizeVec3To(
  out: Float32Array,
  offset: number,
  x: number,
  y: number,
  z: number,
): void {
  const len = Math.hypot(x, y, z) || 1;
  out[offset + 0] = x / len;
  out[offset + 1] = y / len;
  out[offset + 2] = z / len;
  out[offset + 3] = 0;
}

/**
 * Computes `[A_unit, B_unit, P0_hat, Q0_hat]` (`vec4` x 4 = 16 floats per edge).
 */
export function computeCurveBaseControls(
  input: CurveBaseControlsInput,
): CurveBaseControlsResult {
  const curveBaseControls = new Float32Array(input.curveEdgeCount * 16);

  for (let e = 0; e < input.curveEdgeCount; e += 1) {
    const o = input.curveOriginIndexes[e];
    const d = input.curveDestIndexes[e];
    const ob = o * 16;
    const db = d * 16;

    const ax = input.cityNedToEcef[ob + 12];
    const ay = input.cityNedToEcef[ob + 13];
    const az = input.cityNedToEcef[ob + 14];
    const aLen = Math.hypot(ax, ay, az) || 1;
    const uax = ax / aLen;
    const uay = ay / aLen;
    const uaz = az / aLen;

    const bx = input.cityNedToEcef[db + 12];
    const by = input.cityNedToEcef[db + 13];
    const bz = input.cityNedToEcef[db + 14];
    const bLen = Math.hypot(bx, by, bz) || 1;
    const ubx = bx / bLen;
    const uby = by / bLen;
    const ubz = bz / bLen;

    const outBase = e * 16;
    curveBaseControls[outBase + 0] = uax;
    curveBaseControls[outBase + 1] = uay;
    curveBaseControls[outBase + 2] = uaz;
    curveBaseControls[outBase + 3] = 0;

    curveBaseControls[outBase + 4] = ubx;
    curveBaseControls[outBase + 5] = uby;
    curveBaseControls[outBase + 6] = ubz;
    curveBaseControls[outBase + 7] = 0;

    normalizeVec3To(
      curveBaseControls,
      outBase + 8,
      uax + (ubx - uax) * 0.25,
      uay + (uby - uay) * 0.25,
      uaz + (ubz - uaz) * 0.25,
    );
    normalizeVec3To(
      curveBaseControls,
      outBase + 12,
      uax + (ubx - uax) * 0.75,
      uay + (uby - uay) * 0.75,
      uaz + (ubz - uaz) * 0.75,
    );
  }

  return {
    curveEdgeCount: input.curveEdgeCount,
    curveBaseControls,
  };
}
