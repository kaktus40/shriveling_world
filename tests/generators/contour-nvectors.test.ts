/**
 * @module tests/generators/contour-nvectors.test
 * RED/GREEN tests for REQ-GEN-004 (`contour-nvectors`):
 * GeoJSON Polygon/MultiPolygon/Feature/FeatureCollection parsing,
 * closing-point stripping, closed-ring rejection, optional micro-segment
 * simplification, great-circle densification, and unit ECEF n-vectors.
 */

import { describe, expect, it } from "vitest";
import {
  buildContourNVectors,
  densifySphericalRing,
  openGeoJsonRing,
} from "../../src/geometry/spherical.js";

describe("REQ-GEN-004: contour-nvectors", () => {
  it("strips one closing duplicate point and rejects closed rings in lower-level densifier", () => {
    const opened = openGeoJsonRing([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
    expect(opened).toHaveLength(3);

    expect(() =>
      densifySphericalRing(
        [
          [0, 0],
          [0.1, 0],
          [0.1, 0.1],
          [0, 0],
        ],
        0.05,
      ),
    ).toThrow();
  });

  it("emits deterministic unit ECEF contourPoints (stride 4) and contourMeta", () => {
    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 10],
                [0, 0],
              ],
            ],
          },
        },
        {
          type: "Feature",
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [20, 20],
                  [25, 20],
                  [25, 25],
                  [20, 20],
                ],
              ],
            ],
          },
        },
      ],
    };

    const result = buildContourNVectors(geojson, {
      maxSegmentRad: 0.05,
    });
    expect(result.contourMeta).toHaveLength(2);
    expect(result.contourMeta[0].featureIndex).toBe(0);
    expect(result.contourMeta[1].featureIndex).toBe(1);

    // Every emitted n-vector must have unit length
    for (let i = 0; i < result.pointCount; i += 1) {
      const x = result.contourPoints[i * 4];
      const y = result.contourPoints[i * 4 + 1];
      const z = result.contourPoints[i * 4 + 2];
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 10);
    }
  });

  it("optionally simplifies redundant micro-segments within angular tolerance", () => {
    const geojson = {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [0.0001, 0],
          [0.0002, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ],
      ],
    };

    const unsimplified = buildContourNVectors(geojson, { maxSegmentRad: 1 });
    const simplified = buildContourNVectors(geojson, {
      maxSegmentRad: 1,
      minSegmentRad: 0.005,
    });
    expect(simplified.pointCount).toBeLessThan(unsimplified.pointCount);
  });
});
