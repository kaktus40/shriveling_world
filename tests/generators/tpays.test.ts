/**
 * L10 TDD tests for border-raycast-tpays (REQ-GEN-012).
 * Verifies nearest valid great-circle contour intersections in radians,
 * infinity when none, optional city contour restriction, validation, and a
 * real 19-contour check.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeBorderRaycastTpays } from "../../src/compute/generators/border-raycast-tpays";
import { computeContourNvectors } from "../../src/compute/generators/contour-nvectors";
import { computeStaticCityMatrices } from "../../src/compute/generators/static-city-matrices";
import { DataError } from "../../src/core/data/errors";

const RADIANS = Math.PI / 180;

function cityLonLat(entries: readonly [number, number][]): Float64Array {
  const out = new Float64Array(entries.length * 2);
  entries.forEach(([lonDeg, latDeg], index) => {
    out[index * 2] = lonDeg * RADIANS;
    out[index * 2 + 1] = latDeg * RADIANS;
  });
  return out;
}

function matricesFor(entries: readonly [number, number][]): Float64Array {
  return computeStaticCityMatrices({
    cityLonLat: cityLonLat(entries),
    earthRadius: 6_371_000,
  }).cityNedToEcef;
}

function squareContours(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
) {
  return computeContourNvectors({
    geojsonContours: [
      {
        name: "square.geojson",
        text: JSON.stringify({
          type: "Polygon",
          coordinates: [
            [
              [minLon, minLat],
              [maxLon, minLat],
              [maxLon, maxLat],
              [minLon, maxLat],
              [minLon, minLat],
            ],
          ],
        }),
      },
    ],
    maxSegmentRad: 0.005,
  });
}

describe("REQ-GEN-012 border-raycast-tpays", () => {
  it("T-REQ-GEN-012-U01 computes nearest contour intersection in radians for cardinal rays", () => {
    const contours = squareContours(-1, -1, 1, 1);
    const matrices = matricesFor([[0, 0]]);
    const result = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      azimuthSampleCount: 4,
      cityContourIndex: new Int32Array([0]),
    });
    expect(result.length).toBe(4);
    // Samples at 0 (north), pi/2 (east), pi (south), 3pi/2 (west).
    const expected = 1 * RADIANS;
    for (let sample = 0; sample < 4; sample += 1) {
      expect(result[sample]).toBeCloseTo(expected, 5);
    }
    // Omitting cityContourIndex evaluates all contours for the same result.
    const allContours = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      azimuthSampleCount: 4,
    });
    expect(Array.from(allContours)).toEqual(Array.from(result));
  });

  it("T-REQ-GEN-012-U02 returns infinity for missing contours, invalid city contour, or rays that do not intersect", () => {
    const matrices = matricesFor([[0, 0]]);
    const farSquare = squareContours(20, 20, 22, 22);
    const missed = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: farSquare.contourPoints,
      contourMeta: farSquare.contourMeta,
      azimuthSampleCount: 4,
    });
    expect(Array.from(missed)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]);
    const square = squareContours(-1, -1, 1, 1);
    const outsideIndex = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: square.contourPoints,
      contourMeta: square.contourMeta,
      azimuthSampleCount: 2,
      cityContourIndex: new Int32Array([-1]),
    });
    expect(Array.from(outsideIndex)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]);
    const badIndex = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: square.contourPoints,
      contourMeta: square.contourMeta,
      azimuthSampleCount: 2,
      cityContourIndex: new Int32Array([5]),
    });
    expect(Array.from(badIndex)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]);
    const noContours = computeBorderRaycastTpays({
      cityNedToEcef: matrices,
      contourPoints: new Float64Array(),
      contourMeta: {
        contourCount: 0,
        pointCount: 0,
        offsets: new Int32Array([0]),
        featureIndices: new Int32Array(),
        polygonIndices: new Int32Array(),
        ringIndices: new Int32Array(),
        sourceNames: [],
      },
      azimuthSampleCount: 3,
    });
    expect(Array.from(noContours)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]);
  });

  it("T-REQ-GEN-012-U03 validates inputs and handles the real 19 contour", () => {
    const contours = squareContours(-1, -1, 1, 1);
    const matrices = matricesFor([[0, 0]]);
    for (const azimuthSampleCount of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        computeBorderRaycastTpays({
          cityNedToEcef: matrices,
          contourPoints: contours.contourPoints,
          contourMeta: contours.contourMeta,
          azimuthSampleCount,
        }),
      ).toThrow(DataError);
    }
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: new Float64Array(15),
        contourPoints: contours.contourPoints,
        contourMeta: contours.contourMeta,
        azimuthSampleCount: 4,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: matrices,
        contourPoints: new Float64Array(3),
        contourMeta: contours.contourMeta,
        azimuthSampleCount: 4,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: matrices,
        contourPoints: contours.contourPoints,
        contourMeta: { ...contours.contourMeta, pointCount: 1 },
        azimuthSampleCount: 4,
      }),
    ).toThrow(DataError);
    const zeroPoints = new Float64Array(contours.contourPoints);
    zeroPoints[0] = 0;
    zeroPoints[1] = 0;
    zeroPoints[2] = 0;
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: matrices,
        contourPoints: zeroPoints,
        contourMeta: contours.contourMeta,
        azimuthSampleCount: 4,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: matrices,
        contourPoints: contours.contourPoints,
        contourMeta: {
          ...contours.contourMeta,
          offsets: new Int32Array([0, 999]),
        },
        azimuthSampleCount: 4,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeBorderRaycastTpays({
        cityNedToEcef: matrices,
        contourPoints: contours.contourPoints,
        contourMeta: contours.contourMeta,
        azimuthSampleCount: 4,
        cityContourIndex: new Int32Array([0, 0]),
      }),
    ).toThrow(DataError);

    const real = computeContourNvectors({
      geojsonContours: [
        {
          name: "19.geojson",
          text: readFileSync("datasets/19/19.geojson", "utf8") as string,
        },
      ],
      maxSegmentRad: 0.02,
    });
    const brive = matricesFor([[1.52, 45.14]]);
    const tpays = computeBorderRaycastTpays({
      cityNedToEcef: brive,
      contourPoints: real.contourPoints,
      contourMeta: real.contourMeta,
      azimuthSampleCount: 8,
      cityContourIndex: new Int32Array([0]),
    });
    expect(tpays.length).toBe(8);
    for (let sample = 0; sample < 8; sample += 1) {
      const value = tpays[sample] as number;
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(Math.PI);
    }
  });
});
