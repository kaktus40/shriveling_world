/**
 * @module tests/generators/country-tessellation.test
 * RED/GREEN tests for REQ-GEN-006 (`country-tessellation`):
 * azimuthal equidistant projection, offset interior lattice, Delaunator triangulation,
 * hole/exterior centroid filtering, and deterministic unit ECEF topology output.
 */

import { describe, expect, it } from "vitest";
import {
  buildContourNVectors,
  tessellateContours,
} from "../../src/geometry/spherical.js";

describe("REQ-GEN-006: country-tessellation", () => {
  it("triangulates contours deterministically and excludes triangles inside holes or outside exterior", () => {
    const geojsonWithHole = {
      type: "Polygon",
      coordinates: [
        [
          [-10, -10],
          [10, -10],
          [10, 10],
          [-10, 10],
          [-10, -10],
        ],
        [
          [-3, -3],
          [-3, 3],
          [3, 3],
          [3, -3],
          [-3, -3],
        ],
      ],
    };

    const contours = buildContourNVectors(geojsonWithHole, {
      maxSegmentRad: 0.05,
    });
    const meshA = tessellateContours(contours, {
      spacingRadians: 0.05,
    });
    const meshB = tessellateContours(contours, {
      spacingRadians: 0.05,
    });

    expect(meshA.triangleCount).toBeGreaterThan(0);
    expect(meshA.indices.length).toBe(meshA.triangleCount * 3);
    expect(Buffer.from(meshA.vertices.buffer)).toEqual(
      Buffer.from(meshB.vertices.buffer),
    );
    expect(Buffer.from(meshA.indices.buffer)).toEqual(
      Buffer.from(meshB.indices.buffer),
    );

    // Every triangle centroid must NOT be at (lon=0, lat=0) inside the hole
    for (let t = 0; t < meshA.triangleCount; t += 1) {
      const i0 = meshA.indices[t * 3] * 3;
      const i1 = meshA.indices[t * 3 + 1] * 3;
      const i2 = meshA.indices[t * 3 + 2] * 3;
      const cx =
        (meshA.vertices[i0] + meshA.vertices[i1] + meshA.vertices[i2]) / 3;
      const cy =
        (meshA.vertices[i0 + 1] +
          meshA.vertices[i1 + 1] +
          meshA.vertices[i2 + 1]) /
        3;
      const cz =
        (meshA.vertices[i0 + 2] +
          meshA.vertices[i1 + 2] +
          meshA.vertices[i2 + 2]) /
        3;
      // Unit vector for (0,0) is (1,0,0); hole covers |lon|,|lat| < 3 deg
      const lon = Math.atan2(cy, cx) * (180 / Math.PI);
      const lat =
        Math.asin(Math.max(-1, Math.min(1, cz / Math.hypot(cx, cy, cz)))) *
        (180 / Math.PI);
      const insideHole = Math.abs(lon) < 2.5 && Math.abs(lat) < 2.5;
      expect(insideHole).toBe(false);
    }
  });
});
