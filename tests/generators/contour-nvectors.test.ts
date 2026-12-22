/**
 * L8 TDD tests for the contour-nvectors generator (REQ-GEN-004).
 * Verifies GeoJSON ring extraction/opening, angular-threshold densification,
 * ECEF unit n-vectors in vec4 layout, deterministic metadata, closed-ring
 * rejection, and malformed input errors.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildContourPointsFromRings,
  computeContourNvectors,
  parseGeoJsonContours,
} from "../../src/compute/generators/contour-nvectors";
import { DataError } from "../../src/core/data/errors";
import { angularDistance, lonLatToNvector } from "../../src/geometry/sphere";

function nv(lonDeg: number, latDeg: number): [number, number, number] {
  return lonLatToNvector((lonDeg * Math.PI) / 180, (latDeg * Math.PI) / 180);
}

function geoJson(
  name: string,
  geometry: unknown,
  type = "FeatureCollection",
): { name: string; text: string } {
  const payload =
    type === "FeatureCollection"
      ? {
          type,
          features: [{ type: "Feature", properties: {}, geometry }],
        }
      : { type, properties: {}, geometry };
  return { name, text: JSON.stringify(payload) };
}

const SQUARE = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ],
};

describe("REQ-GEN-004 contour-nvectors", () => {
  it("T-REQ-GEN-004-U01 opens rings, densifies by maxSegmentRad, and outputs unit n-vectors with contour id in w", () => {
    const result = computeContourNvectors({
      geojsonContours: [geoJson("square.geojson", SQUARE)],
      maxSegmentRad: 0.01,
    });
    const meta = result.contourMeta;
    expect(meta.contourCount).toBe(1);
    expect(meta.pointCount).toBeGreaterThan(4);
    expect(result.contourPoints.length).toBe(meta.pointCount * 4);
    expect(Array.from(meta.offsets)).toEqual([0, meta.pointCount]);
    expect(Array.from(meta.featureIndices)).toEqual([0]);
    expect(Array.from(meta.polygonIndices)).toEqual([0]);
    expect(Array.from(meta.ringIndices)).toEqual([0]);
    expect(meta.sourceNames).toEqual(["square.geojson"]);

    const points = result.contourPoints;
    for (let i = 0; i < meta.pointCount; i += 1) {
      const x = points[i * 4] as number;
      const y = points[i * 4 + 1] as number;
      const z = points[i * 4 + 2] as number;
      const w = points[i * 4 + 3] as number;
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
      expect(w).toBe(0);
    }
    // First point is the open-ring start at lon=0,lat=0.
    expect(Array.from(points.slice(0, 3))).toEqual(
      Array.from(nv(0, 0)).map((value) => value),
    );
    // Output ring is open: first != last.
    const last = meta.pointCount - 1;
    const firstVec: [number, number, number] = [
      points[0] as number,
      points[1] as number,
      points[2] as number,
    ];
    const lastVec: [number, number, number] = [
      points[last * 4] as number,
      points[last * 4 + 1] as number,
      points[last * 4 + 2] as number,
    ];
    expect(angularDistance(firstVec, lastVec)).toBeGreaterThan(1e-6);
    // Cyclic angular steps obey the angular threshold.
    for (let i = 0; i < meta.pointCount; i += 1) {
      const a: [number, number, number] = [
        points[i * 4] as number,
        points[i * 4 + 1] as number,
        points[i * 4 + 2] as number,
      ];
      const j = (i + 1) % meta.pointCount;
      const b: [number, number, number] = [
        points[j * 4] as number,
        points[j * 4 + 1] as number,
        points[j * 4 + 2] as number,
      ];
      expect(angularDistance(a, b)).toBeLessThanOrEqual(0.01 + 1e-9);
    }
  });

  it("T-REQ-GEN-004-U02 extracts MultiPolygon rings with holes in deterministic order and handles the real 19 GeoJSON", () => {
    const multi = {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
            [0, 0],
          ],
          [
            [0.5, 0.5],
            [1.5, 0.5],
            [1.5, 1.5],
            [0.5, 1.5],
            [0.5, 0.5],
          ],
        ],
        [
          [
            [5, 5],
            [6, 5],
            [6, 6],
            [5, 6],
            [5, 5],
          ],
        ],
      ],
    };
    const parsed = parseGeoJsonContours([geoJson("multi.geojson", multi)]);
    expect(parsed.length).toBe(3);
    expect(parsed.map((ring) => ring.featureIndex)).toEqual([0, 0, 0]);
    expect(parsed.map((ring) => ring.polygonIndex)).toEqual([0, 0, 1]);
    expect(parsed.map((ring) => ring.ringIndex)).toEqual([0, 1, 0]);
    expect(parsed.every((ring) => ring.sourceName === "multi.geojson")).toBe(
      true,
    );
    const result = computeContourNvectors({
      geojsonContours: [geoJson("multi.geojson", multi)],
      maxSegmentRad: 0.05,
    });
    expect(Array.from(result.contourMeta.ringIndices)).toEqual([0, 1, 0]);
    expect(Array.from(result.contourMeta.polygonIndices)).toEqual([0, 0, 1]);
    const second = computeContourNvectors({
      geojsonContours: [geoJson("multi.geojson", multi)],
      maxSegmentRad: 0.05,
    });
    expect(Array.from(second.contourPoints)).toEqual(
      Array.from(result.contourPoints),
    );
    expect(Array.from(second.contourMeta.offsets)).toEqual(
      Array.from(result.contourMeta.offsets),
    );

    const text = readFileSync("datasets/19/19.geojson", "utf8") as string;
    const real = computeContourNvectors({
      geojsonContours: [{ name: "19.geojson", text }],
      maxSegmentRad: 0.01,
    });
    expect(real.contourMeta.contourCount).toBe(1);
    expect(real.contourMeta.sourceNames).toEqual(["19.geojson"]);
    expect(real.contourMeta.pointCount).toBeGreaterThan(10);
    for (let i = 0; i < real.contourMeta.pointCount; i += 1) {
      const x = real.contourPoints[i * 4] as number;
      const y = real.contourPoints[i * 4 + 1] as number;
      const z = real.contourPoints[i * 4 + 2] as number;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    }
  });

  it("T-REQ-GEN-004-U03 rejects closed rings, invalid coordinates/GeoJSON, and invalid maxSegmentRad", () => {
    const closed = [nv(0, 0), nv(1, 0), nv(1, 1), nv(0, 0)];
    try {
      buildContourPointsFromRings(
        [
          {
            featureIndex: 0,
            polygonIndex: 0,
            ringIndex: 0,
            sourceName: "closed.geojson",
            points: closed,
          },
        ],
        0.01,
      );
      throw new Error("Expected closed-ring rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      expect((error as DataError).message).toMatch(/closed contour ring/i);
    }

    expect(() =>
      parseGeoJsonContours([
        geoJson("bad.geojson", {
          type: "Polygon",
          coordinates: [
            [
              [200, 0],
              [1, 0],
              [1, 1],
            ],
          ],
        }),
      ]),
    ).toThrow(DataError);
    expect(() =>
      parseGeoJsonContours([{ name: "broken.geojson", text: "{" }]),
    ).toThrow(DataError);
    expect(() =>
      computeContourNvectors({
        geojsonContours: [geoJson("square.geojson", SQUARE)],
        maxSegmentRad: 0,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeContourNvectors({
        geojsonContours: [geoJson("square.geojson", SQUARE)],
        maxSegmentRad: Number.NaN,
      }),
    ).toThrow(DataError);

    const empty = computeContourNvectors({
      geojsonContours: [],
      maxSegmentRad: 0.01,
    });
    expect(empty.contourMeta.contourCount).toBe(0);
    expect(empty.contourMeta.pointCount).toBe(0);
    expect(Array.from(empty.contourMeta.offsets)).toEqual([0]);
    expect(empty.contourPoints.length).toBe(0);
  });
});
