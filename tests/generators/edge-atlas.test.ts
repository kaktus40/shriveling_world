/**
 * @module tests/generators/edge-atlas.test
 * RED/GREEN tests for REQ-GEN-011 (`edge-transport-atlas`):
 * splits terrestrial (bidirectional, city-ordered with `edgeRangesByCity`)
 * and non-terrestrial curve edges without a separate annual filter pass.
 */

import { describe, expect, it } from "vitest";
import { buildEdgeTransportAtlas } from "../../src/compute/generators/edge-transport-atlas/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-011: edge-transport-atlas", () => {
  it("builds static terrestrial bidirectional atlas and non-terrestrial curve atlas", () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0,
      0, // 0: (0,0)
      0,
      1 * degToRad, // 1: North 1°
      1 * degToRad,
      0, // 2: East 1°
    ]);
    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);

    const atlas = buildEdgeTransportAtlas({
      cityCount: 3,
      cityNedToEcef: matrices,
      modeTerrestrial: new Uint8Array([1, 0]), // mode 0: road, mode 1: air
      edges: [
        {
          originIndex: 0,
          destIndex: 1,
          modeDenseIndex: 0,
          eYearBegin: 1950,
          eYearEnd: 2000,
        },
        {
          originIndex: 0,
          destIndex: 2,
          modeDenseIndex: 1,
          eYearBegin: 1970,
          eYearEnd: 2020,
        },
        {
          originIndex: 1,
          destIndex: 2,
          modeDenseIndex: 1,
          eYearBegin: 1980,
          eYearEnd: 2020,
        },
        {
          originIndex: 0,
          destIndex: 0,
          modeDenseIndex: 0,
          eYearBegin: 1950,
          eYearEnd: 2000,
        },
      ],
    });

    // Terrestrial edge 0<->1 emits 2 directed entries (0->1 and 1->0); self-loop ignored
    expect(atlas.terrestrialEdgeCount).toBe(2);
    expect(atlas.edgeRangesByCity[0 * 2 + 0]).toBe(0);
    expect(atlas.edgeRangesByCity[0 * 2 + 1]).toBe(1);
    expect(atlas.edgeRangesByCity[1 * 2 + 0]).toBe(1);
    expect(atlas.edgeRangesByCity[1 * 2 + 1]).toBe(1);
    expect(atlas.edgeRangesByCity[2 * 2 + 1]).toBe(0);

    // 0->1 is due North (azimuth ~ 0), 1->0 is due South (azimuth ~ pi)
    expect(atlas.terrestrialAzimuthRadians[0]).toBeCloseTo(0, 5);
    expect(atlas.terrestrialAzimuthRadians[1]).toBeCloseTo(Math.PI, 4);
    expect(atlas.terrestrialThetaRadians[0]).toBeCloseTo(1 * degToRad, 5);

    // Aerial edges 0->2 and 1->2 go to curveEdgesStatic sorted by originIndex
    expect(atlas.curveEdgeCount).toBe(2);
    expect(atlas.curveOriginIndexes[0]).toBe(0);
    expect(atlas.curveDestIndexes[0]).toBe(2);
    expect(atlas.curveOriginIndexes[1]).toBe(1);
    expect(atlas.curveThetaRadians[0]).toBeCloseTo(1 * degToRad, 5);
  });
});
