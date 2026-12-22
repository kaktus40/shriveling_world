/**
 * @module tests/generators/tpays.test
 * RED/GREEN tests for REQ-GEN-012 (`border-raycast-tpays`):
 * computes `tPaysRadians[C * 360]` at `N = 360` in `dataset` scope,
 * subsampled by `360 / N`, returning `+Infinity` when no forward hit exists.
 */

import { describe, expect, it } from "vitest";
import {
  computeBorderRaycastTpays,
  sampleTpaysAtN,
} from "../../src/compute/generators/border-raycast-tpays/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { buildContourNVectors } from "../../src/geometry/spherical.js";

describe("REQ-GEN-012: border-raycast-tpays", () => {
  it("raycasts great-circle planes against country contour and subsamples by 360/N", () => {
    const degToRad = Math.PI / 180;
    const contour = buildContourNVectors(
      {
        type: "Polygon",
        coordinates: [
          [
            [-2, -2],
            [2, -2],
            [2, 2],
            [-2, 2],
            [-2, -2],
          ],
        ],
      },
      { maxSegmentRad: 0.05 },
    );

    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 10 * degToRad, 10 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const cityContourIndex = new Int32Array([0, -1]);

    const result = computeBorderRaycastTpays({
      cityCount: 2,
      cityNedToEcef: matrices,
      cityContourIndex,
      contourPoints: contour.contourPoints,
      contourMeta: contour.contourMeta,
    });

    expect(result.tPaysRadians.length).toBe(2 * 360);
    // City 0 at (0,0) inside [-2,2]x[-2,2] square hits ~2° in North/East/South/West
    expect(result.tPaysRadians[0]).toBeCloseTo(2 * degToRad, 4);
    expect(result.tPaysRadians[90]).toBeCloseTo(2 * degToRad, 4);
    expect(sampleTpaysAtN(result.tPaysRadians, 0, 1, 15)).toBeCloseTo(
      result.tPaysRadians[360 / 15],
      6,
    );

    // City 1 has cityContourIndex = -1 => +Infinity for all 360 rays
    expect(result.tPaysRadians[360]).toBe(Number.POSITIVE_INFINITY);
  });
});
