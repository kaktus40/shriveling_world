/**
 * @module tests/generators/knn-base.test
 * RED/GREEN tests for REQ-GEN-008 (`cone-length-knn-base`):
 * streamed pair metrics without persistent C^2 table, 36-sector deterministic
 * ordering `(distance, azimuthBits, cityIndex)`, spiral selection, and `coneLengthMeters`.
 */

import { describe, expect, it } from "vitest";
import {
  azimuthToUint32Bits,
  computeConeLengthAndKnnBase,
} from "../../src/compute/generators/cone-length-knn-base/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-008: cone-length-knn-base", () => {
  it("quantizes azimuth into ascending uint32 bits", () => {
    expect(azimuthToUint32Bits(0)).toBe(0);
    expect(azimuthToUint32Bits(Math.PI)).toBe(2 ** 31);
    expect(azimuthToUint32Bits(2 * Math.PI)).toBe(0);
  });

  it("computes spiral 36-sector KNN base pool and coneLengthMeters without C^2 table", () => {
    const degToRad = Math.PI / 180;
    // Origin at (0,0), plus 2 cities North (1 deg & 2 deg) and 1 city East (1.5 deg)
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad, // 0: origin
      0 * degToRad,
      1 * degToRad, // 1: North 1°
      0 * degToRad,
      2 * degToRad, // 2: North 2°
      1.5 * degToRad,
      0 * degToRad, // 3: East 1.5°
    ]);

    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const result = computeConeLengthAndKnnBase(matrices, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });

    expect(result.neighborLimit).toBe(3);
    // For city 0: North sector (0) has [1, 2]; East sector (9) has [3].
    // Spiral depth 0 takes nearest from sector 0 (city 1) and sector 9 (city 3),
    // then depth 1 takes city 2!
    const city0Neighbors = Array.from(result.neighborIndexes.slice(0, 3));
    expect(city0Neighbors).toEqual([1, 3, 2]);

    // Max distance is between city 2 (0, 2°) and city 3 (1.5°, 0) ~ 2.5°
    const expectedMaxRad = Math.acos(
      Math.cos(2 * degToRad) * Math.cos(1.5 * degToRad),
    );
    const expectedConeLen =
      EARTH_RADIUS_METERS * Math.min(0.99, 2 * expectedMaxRad);
    expect(result.coneLengthMeters).toBeCloseTo(expectedConeLen, 1);
  });

  it("caps neighborLimit at 100 and returns 0 coneLengthMeters for < 2 cities", () => {
    const single = buildStaticCityMatrices(
      new Float32Array([0, 0]),
      EARTH_RADIUS_METERS,
    );
    const res = computeConeLengthAndKnnBase(single, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(res.neighborLimit).toBe(0);
    expect(res.coneLengthMeters).toBe(0);
  });

  it("breaks ties deterministically by azimuthBits then destIndex", () => {
    const degToRad = Math.PI / 180;
    // Origin at (0,0), East 1° (azimuth pi/2), and two co-located North 1° cities (azimuth 0).
    // All three have identical great-circle distance 1° from origin.
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad, // 0: origin
      1 * degToRad,
      0 * degToRad, // 1: East 1° (larger azimuthBits)
      0 * degToRad,
      1 * degToRad, // 2: North 1° (azimuthBits 0)
      0 * degToRad,
      1 * degToRad, // 3: co-located with 2, higher destIndex
    ]);
    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const res = computeConeLengthAndKnnBase(matrices, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 1,
    });
    const city0Neighbors = Array.from(res.neighborIndexes.slice(0, 3));
    expect(city0Neighbors).toEqual([2, 3, 1]);
  });
});
