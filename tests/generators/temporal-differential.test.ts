/**
 * @module tests/generators/temporal-differential.test
 * RED/GREEN tests for REQ-GEN-034 (`temporal-differential`):
 * computes deltaT = T(y2) - T(y1) accessibility gains and detects
 * tunnel-effect cities bypassed/engulfed under fast corridors (e.g. Bonn under Koln).
 */

import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import {
  computeTemporalDifferential,
  detectTunnelEffectCities,
} from "../../src/compute/generators/temporal-differential/generator.js";

describe("REQ-GEN-034: temporal-differential & tunnel-effect", () => {
  it("computes deltaT = T(y2) - T(y1) and green/red accessibility colors", () => {
    const res = computeTemporalDifferential({
      travelTimeYear1Seconds: new Float32Array([0, 7200, 3600]),
      travelTimeYear2Seconds: new Float32Array([0, 3600, 5400]),
    });

    expect(res.deltaTSeconds[0]).toBe(0);
    expect(res.deltaTSeconds[1]).toBe(-3600);
    expect(res.relativeGain[1]).toBeCloseTo(0.5, 4);
    // City 1 improved -> green > red
    expect(res.deltaColorsRgb[1 * 3 + 1]).toBeGreaterThan(
      res.deltaColorsRgb[1 * 3 + 0],
    );
    // City 2 worsened -> red > green
    expect(res.deltaTSeconds[2]).toBe(1800);
    expect(res.deltaColorsRgb[2 * 3 + 0]).toBeGreaterThan(
      res.deltaColorsRgb[2 * 3 + 1],
    );
  });

  it("detects slow cities engulfed/bypassed by a fast neighbor corridor (Koln/Bonn)", () => {
    const deg = Math.PI / 180;
    // City 0 = Koln (fast, alpha=0.05), City 1 = Bonn (slow, alpha=1.35) at 0.25 deg (~28 km)
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.25 * deg, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 12;
    const coneAlphaByRay = new Float32Array(2 * N);
    coneAlphaByRay.fill(0.05, 0, N);
    coneAlphaByRay.fill(1.35, N, 2 * N);

    const tunnels = detectTunnelEffectCities({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      coneAlphaByRay,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
    });

    expect(tunnels.length).toBe(1);
    expect(tunnels[0].cityIndex).toBe(1);
    expect(tunnels[0].bypassingNeighborIndex).toBe(0);
    expect(tunnels[0].alphaDiffRad).toBeGreaterThan(1.0);
  });
});
