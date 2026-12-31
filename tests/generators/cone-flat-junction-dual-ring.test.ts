/**
 * @module tests/generators/cone-flat-junction-dual-ring.test
 * Unit tests for `REQ-GEN-031` (`cone-flat-junction-dual-ring`, Piste B):
 * unified 2-ring cone mesh (`apex -> midRing -> outerRim`) with GTS V-fold
 * toward flat `0°` HST cones and regular outer slopes.
 */

import { describe, expect, it } from "vitest";
import { computeConeFlatJunctionDualRing } from "../../src/compute/generators/cone-flat-junction-dual-ring/generator.js";
import dualRingManifest from "../../src/compute/generators/cone-flat-junction-dual-ring/manifest.json" with {
  type: "json",
};
import { computeConeGeometry } from "../../src/compute/generators/cone-geometry/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-031: cone-flat-junction-dual-ring (Piste B)", () => {
  it("builds a unified 2-ring mesh with V-fold toward flat HST cone and regular exterior", () => {
    expect(dualRingManifest.variantGroup.group).toBe("cone-flat-junction");
    expect(dualRingManifest.variantGroup.default).toBe(false);

    const degToRad = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 2 * degToRad, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 24;
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices,
      annualGlobals: new Float32Array([300, 60, Math.PI / 4, 0]),
      modeAlpha: new Float32Array([Math.PI / 4, 0]),
      modeCount: 2,
      yearIndex: 0,
      year: 1994,
      edgeRangesByCity: new Uint32Array([0, 1, 1, 0]),
      terrestrialModeDenseIndexes: new Uint32Array([1]),
      terrestrialYearBegin: new Int32Array([1990]),
      terrestrialYearEnd: new Int32Array([2025]),
      terrestrialAzimuthRadians: new Float32Array([Math.PI / 2]),
      coneLengthMeters: 500_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: N,
      coneShapeMode: "fastest-terrestrial",
    });

    const geom = computeConeGeometry({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: new Float32Array(2 * N).fill(Number.POSITIVE_INFINITY),
      tPaysRadians: new Float32Array(2 * N).fill(Number.POSITIVE_INFINITY),
      coneRestrictionMode: "raw",
    });

    const res = computeConeFlatJunctionDualRing({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    // 2 * N + 1 vertices per city: apex + N midRing + N outerRim
    expect(res.positionsEcef.length).toBe(2 * (2 * N + 1) * 3);
    // 3 triangles per sector (1 inner + 2 outer quad) * N * 2 cities
    expect(res.indexBuffer.length).toBe(2 * N * 3 * 3);
    expect(res.foldApplied).toBe(true);

    // City 1 West ray (toward flat City 0, r = 3*N/4 = 18): midRing at valley (< R), outerRim at R
    const city1Base = 1 * (2 * N + 1);
    const westMidIdx = (city1Base + 1 + (3 * N) / 4) * 3;
    const westOutIdx = (city1Base + 1 + N + (3 * N) / 4) * 3;
    const westMidR = Math.hypot(
      res.positionsEcef[westMidIdx + 0],
      res.positionsEcef[westMidIdx + 1],
      res.positionsEcef[westMidIdx + 2],
    );
    const westOutR = Math.hypot(
      res.positionsEcef[westOutIdx + 0],
      res.positionsEcef[westOutIdx + 1],
      res.positionsEcef[westOutIdx + 2],
    );
    expect(westMidR).toBeLessThan(EARTH_RADIUS_METERS - 10_000);
    expect(westOutR).toBeCloseTo(EARTH_RADIUS_METERS, -2);
  });
});
