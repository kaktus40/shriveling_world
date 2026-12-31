/**
 * @module tests/generators/cone-isochrones.test
 * RED/GREEN tests for REQ-GEN-033 (`cone-isochrones`):
 * computes shortest travel times from a selected origin city and extracts
 * 3D isochrone contour segments (1h / 2h / 4h) along cone surfaces.
 */

import { describe, expect, it } from "vitest";
import { computeConeIsochrones } from "../../src/compute/generators/cone-isochrones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-033: cone-isochrones", () => {
  it("computes shortest travel times and generates 3D contour segments on reachable cones", () => {
    const deg = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 1 * deg, 0, 3 * deg, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 12;
    const coneFinalEcef = new Float32Array(3 * N * 4);
    const coneAlphaByRay = new Float32Array(3 * N).fill(1.0);
    for (let c = 0; c < 3; c += 1) {
      const mb = c * 16;
      for (let r = 0; r < N; r += 1) {
        const th = (r * Math.PI * 2) / N;
        const vx = 400_000 * Math.cos(1.0) * Math.cos(th);
        const vy = 400_000 * Math.cos(1.0) * Math.sin(th);
        const vz = 400_000 * Math.sin(1.0);
        const idx = (c * N + r) * 4;
        coneFinalEcef[idx + 0] =
          matrices[mb + 0] * vx +
          matrices[mb + 4] * vy +
          matrices[mb + 8] * vz +
          matrices[mb + 12];
        coneFinalEcef[idx + 1] =
          matrices[mb + 1] * vx +
          matrices[mb + 5] * vy +
          matrices[mb + 9] * vz +
          matrices[mb + 13];
        coneFinalEcef[idx + 2] =
          matrices[mb + 2] * vx +
          matrices[mb + 6] * vy +
          matrices[mb + 10] * vz +
          matrices[mb + 14];
        coneFinalEcef[idx + 3] = 1;
      }
    }

    const res = computeConeIsochrones({
      cityCount: 3,
      azimuthSampleCount: N,
      centerCityIndex: 0,
      cityNedToEcef: matrices,
      coneFinalEcef,
      coneAlphaByRay,
      edgeOriginIndexes: new Uint32Array([0, 1]),
      edgeDestIndexes: new Uint32Array([1, 2]),
      edgeModeDenseIndexes: new Uint8Array([0, 0]),
      edgeYearBegins: new Int32Array([1990, 1990]),
      edgeYearEnds: new Int32Array([2025, 2025]),
      modeSpeedMps: new Float32Array([50]),
      modeCount: 1,
      year: 2020,
      yearIndex: 0,
      vMaxMps: 100,
      roadSpeedMps: 20,
      thresholdsSeconds: [3600, 7200, 14400],
    });

    expect(res.travelTimeSeconds[0]).toBe(0);
    // 1 deg ≈ 111.195 km at 50 m/s ≈ 2224 s (< 1h = 3600s)
    expect(res.travelTimeSeconds[1]).toBeGreaterThan(2000);
    expect(res.travelTimeSeconds[1]).toBeLessThan(2500);
    // 3 deg ≈ 333.585 km at 50 m/s ≈ 6672 s (< 2h = 7200s)
    expect(res.travelTimeSeconds[2]).toBeGreaterThan(6000);
    expect(res.travelTimeSeconds[2]).toBeLessThan(7200);
    expect(res.isochroneLineIndices.length).toBeGreaterThan(0);
    expect(res.isochroneLineVerticesEcef.length).toBeGreaterThan(0);
  });
});
