/**
 * @module tests/generators/city-contour-index.test
 * RED/GREEN tests for REQ-GEN-005 (`city-contour-index`):
 * spherical point-in-ring test with boundary inclusion and spherical-cap prefilter.
 */

import { describe, expect, it } from "vitest";
import {
  buildContourNVectors,
  computeCityContourIndexes,
} from "../../src/geometry/spherical.js";

describe("REQ-GEN-005: city-contour-index", () => {
  it("assigns first containing contour index, includes boundary, and returns -1 outside", () => {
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
      ],
    };

    const contours = buildContourNVectors(geojson, { maxSegmentRad: 0.05 });
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      5 * degToRad,
      5 * degToRad, // inside -> 0
      0 * degToRad,
      5 * degToRad, // boundary -> 0
      45 * degToRad,
      45 * degToRad, // outside -> -1
    ]);

    const indexes = computeCityContourIndexes(cityLonLat, contours);
    expect(Array.from(indexes)).toEqual([0, 0, -1]);
  });

  it("extracts and indexes contours from real datasets/19/19.geojson", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const geojson = JSON.parse(
      readFileSync(resolve(process.cwd(), "datasets/19/19.geojson"), "utf8"),
    );
    const contours = buildContourNVectors(geojson, {
      maxSegmentRad: 0.05,
      minSegmentRad: 0.001,
    });
    expect(contours.contourMeta.length).toBeGreaterThan(0);
    expect(contours.pointCount).toBeGreaterThan(0);
  });
});
