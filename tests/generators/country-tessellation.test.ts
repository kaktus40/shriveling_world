/**
 * L8 TDD tests for the country-tessellation generator (REQ-GEN-006).
 * Verifies deterministic interior densification, Delaunay triangulation,
 * outside-triangle filtering, hole handling, finite unit vertices, and
 * invalid-input errors.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeContourNvectors } from "../../src/compute/generators/contour-nvectors";
import { computeCountryTessellation } from "../../src/compute/generators/country-tessellation";
import { DataError } from "../../src/core/data/errors";
import {
  lonLatToNvector,
  pointInSphericalRing,
} from "../../src/geometry/sphere";

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function polygonGeoJson(
  name: string,
  polygons: [number, number][][][],
): { name: string; text: string } {
  return {
    name,
    text: JSON.stringify({
      type: "FeatureCollection",
      features: polygons.map((coordinates) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates },
      })),
    }),
  };
}

function closedRing(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
): [number, number][] {
  return [
    [minLon, minLat],
    [maxLon, minLat],
    [maxLon, maxLat],
    [minLon, maxLat],
    [minLon, minLat],
  ];
}

describe("REQ-GEN-006 country-tessellation", () => {
  it("T-REQ-GEN-006-U01 builds a deterministic triangulation inside a square polygon with finite unit vertices", () => {
    const contours = computeContourNvectors({
      geojsonContours: [
        polygonGeoJson("square.geojson", [[closedRing(0, 0, 10, 10)]]),
      ],
      maxSegmentRad: 0.05,
    });
    const first = computeCountryTessellation({
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      spacing: 0.04,
    });
    const second = computeCountryTessellation({
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      spacing: 0.04,
    });
    expect(first.vertexCount).toBeGreaterThan(4);
    expect(first.triangleCount).toBeGreaterThan(0);
    expect(first.vertices.length).toBe(first.vertexCount * 3);
    expect(first.indices.length).toBe(first.triangleCount * 3);
    expect(Array.from(second.vertices)).toEqual(Array.from(first.vertices));
    expect(Array.from(second.indices)).toEqual(Array.from(first.indices));
    for (let i = 0; i < first.vertexCount; i += 1) {
      const x = first.vertices[i * 3] as number;
      const y = first.vertices[i * 3 + 1] as number;
      const z = first.vertices[i * 3 + 2] as number;
      expect(
        Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z),
      ).toBe(true);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    }
    const ring: number[] = [];
    for (let i = 0; i < contours.contourMeta.pointCount; i += 1) {
      ring.push(
        contours.contourPoints[i * 4] as number,
        contours.contourPoints[i * 4 + 1] as number,
        contours.contourPoints[i * 4 + 2] as number,
      );
    }
    for (let triangle = 0; triangle < first.triangleCount; triangle += 1) {
      const a = first.indices[triangle * 3] as number;
      const b = first.indices[triangle * 3 + 1] as number;
      const c = first.indices[triangle * 3 + 2] as number;
      expect(Math.max(a, b, c)).toBeLessThan(first.vertexCount);
      const x =
        ((first.vertices[a * 3] as number) +
          (first.vertices[b * 3] as number) +
          (first.vertices[c * 3] as number)) /
        3;
      const y =
        ((first.vertices[a * 3 + 1] as number) +
          (first.vertices[b * 3 + 1] as number) +
          (first.vertices[c * 3 + 1] as number)) /
        3;
      const z =
        ((first.vertices[a * 3 + 2] as number) +
          (first.vertices[b * 3 + 2] as number) +
          (first.vertices[c * 3 + 2] as number)) /
        3;
      const length = Math.hypot(x, y, z);
      const centroid = [x / length, y / length, z / length];
      expect(
        pointInSphericalRing(
          ring,
          0,
          contours.contourMeta.pointCount,
          3,
          centroid,
        ),
      ).toBe(true);
    }
  });

  it("T-REQ-GEN-006-U02 treats polygon holes as outside and keeps all triangle centroids outside the hole", () => {
    const contours = computeContourNvectors({
      geojsonContours: [
        polygonGeoJson("holed.geojson", [
          [
            closedRing(0, 0, 20, 20),
            [
              [8, 8],
              [12, 8],
              [12, 12],
              [8, 12],
              [8, 8],
            ],
          ],
        ]),
      ],
      maxSegmentRad: 0.06,
    });
    const topology = computeCountryTessellation({
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      spacing: 0.06,
    });
    expect(topology.triangleCount).toBeGreaterThan(0);
    const offsets = contours.contourMeta.offsets;
    const holeStart = offsets[1] as number;
    const holeEnd = offsets[2] as number;
    const ringPoints = (start: number, end: number): number[] => {
      const out: number[] = [];
      for (let i = start; i < end; i += 1) {
        out.push(
          contours.contourPoints[i * 4] as number,
          contours.contourPoints[i * 4 + 1] as number,
          contours.contourPoints[i * 4 + 2] as number,
        );
      }
      return out;
    };
    const outer = ringPoints(offsets[0] as number, holeStart);
    const hole = ringPoints(holeStart, holeEnd);
    for (let triangle = 0; triangle < topology.triangleCount; triangle += 1) {
      const indices = [0, 1, 2].map(
        (k) => topology.indices[triangle * 3 + k] as number,
      );
      const xyz = indices.map((index) => [
        topology.vertices[index * 3] as number,
        topology.vertices[index * 3 + 1] as number,
        topology.vertices[index * 3 + 2] as number,
      ]);
      const centroid = [0, 1, 2].map(
        (axis) =>
          ((xyz[0]?.[axis] as number) +
            (xyz[1]?.[axis] as number) +
            (xyz[2]?.[axis] as number)) /
          3,
      );
      const length = Math.hypot(
        centroid[0] as number,
        centroid[1] as number,
        centroid[2] as number,
      );
      const unit = [0, 1, 2].map((axis) => (centroid[axis] as number) / length);
      expect(pointInSphericalRing(outer, 0, outer.length / 3, 3, unit)).toBe(
        true,
      );
      expect(pointInSphericalRing(hole, 0, hole.length / 3, 3, unit)).toBe(
        false,
      );
    }
  });

  it("T-REQ-GEN-006-U03 rejects invalid spacing and inconsistent contour inputs, and handles empty contours", () => {
    const contours = computeContourNvectors({
      geojsonContours: [
        polygonGeoJson("tiny.geojson", [[closedRing(0, 0, 1, 1)]]),
      ],
      maxSegmentRad: 0.1,
    });
    for (const spacing of [0, -1, Number.NaN]) {
      expect(() =>
        computeCountryTessellation({
          contourPoints: contours.contourPoints,
          contourMeta: contours.contourMeta,
          spacing,
        }),
      ).toThrow(DataError);
    }
    expect(() =>
      computeCountryTessellation({
        contourPoints: contours.contourPoints.slice(0, -4),
        contourMeta: contours.contourMeta,
        spacing: 0.05,
      }),
    ).toThrow(DataError);
    const emptyContours = computeContourNvectors({
      geojsonContours: [],
      maxSegmentRad: 0.1,
    });
    const empty = computeCountryTessellation({
      contourPoints: emptyContours.contourPoints,
      contourMeta: emptyContours.contourMeta,
      spacing: 0.05,
    });
    expect(empty.vertexCount).toBe(0);
    expect(empty.triangleCount).toBe(0);
    expect(empty.vertices.length).toBe(0);
    expect(empty.indices.length).toBe(0);
  });

  it("T-REQ-GEN-006-U04 tessellates the real 19 department contour", () => {
    const contours = computeContourNvectors({
      geojsonContours: [
        {
          name: "19.geojson",
          text: readFileSync("datasets/19/19.geojson", "utf8") as string,
        },
      ],
      maxSegmentRad: 0.01,
    });
    const topology = computeCountryTessellation({
      contourPoints: contours.contourPoints,
      contourMeta: contours.contourMeta,
      spacing: 0.005,
    });
    expect(topology.vertexCount).toBeGreaterThan(3);
    expect(topology.triangleCount).toBeGreaterThan(0);
    expect(topology.indices.length % 3).toBe(0);
    const first = lonLatToNvector(radians(1.5), radians(45.1));
    expect(Array.isArray(first)).toBe(true);
  });
});
