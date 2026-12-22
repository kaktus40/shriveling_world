/**
 * @module tests/generators/cone-intersections-exhaustive.test
 * RED/GREEN tests for REQ-GEN-015 (`cone-intersections-exhaustive`):
 * exhaustive Möller-Trumbore ray-triangle intersection against `kSelectedNeighbor`
 * neighbor cones, returning nearest valid hit in meters or `+Infinity`.
 */

import { describe, expect, it } from "vitest";
import { computeConeIntersectionsExhaustive } from "../../src/compute/generators/cone-intersections-exhaustive/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-015: cone-intersections-exhaustive", () => {
  it("finds nearest Möller-Trumbore intersection with neighbor cone and returns +Infinity when unhit", () => {
    const degToRad = Math.PI / 180;
    // Two nearby cities: city 0 at (0,0), city 1 at (0, 1° North ~ 111 km),
    // with coneLengthMeters = 300 km and alpha = 0.5 rad so their cones intersect.
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });

    // Neighbor pool: city 0 has neighbor 1; city 1 has neighbor 0
    const knnSelectedBySector = new Int32Array([1, 0]);
    const res = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    expect(res.tConesMeters.length).toBe(2 * 12);
    // City 0 ray 0 (North, toward city 1) must hit city 1's cone well before 300 km
    expect(res.tConesMeters[0]).toBeGreaterThan(10_000);
    expect(res.tConesMeters[0]).toBeLessThan(150_000);
    // City 0 ray 6 (South, away from city 1) has no neighbor cone in that direction => +Infinity
    expect(res.tConesMeters[6]).toBe(Number.POSITIVE_INFINITY);

    // kSelectedNeighbor = 0 disables neighbor intersection => all +Infinity
    const resZeroK = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 0,
      azimuthSampleCount: 12,
    });
    expect(resZeroK.tConesMeters[0]).toBe(Number.POSITIVE_INFINITY);
  });
});
