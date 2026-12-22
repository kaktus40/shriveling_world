/**
 * @module tests/generators/raw-cones.test
 * RED/GREEN tests for REQ-GEN-014 (`raw-cones`):
 * circular azimuth scan on `edgeAtlasStatic` with `attenuationRadians` road clamp,
 * smoothstep interpolation, and NED->ECEF rim calculation.
 */

import { describe, expect, it } from "vitest";
import { buildEdgeTransportAtlas } from "../../src/compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../../src/compute/generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-014: raw-cones", () => {
  it("computes rawConeRimEcef and coneAlphaByRay from static edge atlas and annual alpha", () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0,
      0, // 0: origin
      0,
      1 * degToRad, // 1: North 1° (az=0), connected via fast terrestrial rail
    ]);
    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const speedTable = computeSpeedAlphaTable({
      firstYear: 1950,
      lastYear: 1950,
      roadModeDenseIndex: 0,
      modes: [
        { code: 1, terrestrial: true },
        { code: 2, terrestrial: true },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 1950, speedKph: 36 }] }, // 10 m/s
        { modeDenseIndex: 1, points: [{ year: 1950, speedKph: 72 }] }, // 20 m/s => Vmax=20
      ],
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: 2,
      cityNedToEcef: matrices,
      modeTerrestrial: new Uint8Array([1, 1]),
      edges: [
        {
          originIndex: 0,
          destIndex: 1,
          modeDenseIndex: 1,
          eYearBegin: 1950,
          eYearEnd: 2000,
        },
      ],
    });

    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices,
      annualGlobals: speedTable.annualGlobals,
      modeAlpha: speedTable.modeAlpha,
      modeCount: speedTable.modeCount,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: atlas.edgeRangesByCity,
      terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      terrestrialYearBegin: atlas.terrestrialYearBegin,
      terrestrialYearEnd: atlas.terrestrialYearEnd,
      terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
      coneLengthMeters: 100_000,
      attenuationRadians: Math.PI / 6, // 30°
      azimuthSampleCount: 4, // 0°, 90°, 180°, 270°
    });

    expect(raw.coneAlphaByRay.length).toBe(2 * 4);
    expect(raw.rawConeRimEcef.length).toBe(2 * 4 * 4);

    // City 0 ray 0 (North, az=0): exact hit on fast rail edge => alpha = 0 (since rail = Vmax)
    expect(raw.coneAlphaByRay[0]).toBeCloseTo(0, 5);
    // City 0 ray 1 (East, az=90° > attenuation 30° from both sides) => clamped to roadAlpha
    const roadAlpha = speedTable.annualGlobals[2];
    expect(raw.coneAlphaByRay[1]).toBeCloseTo(roadAlpha, 5);

    // All rim ECEF coordinates finite
    for (const v of raw.rawConeRimEcef) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});
