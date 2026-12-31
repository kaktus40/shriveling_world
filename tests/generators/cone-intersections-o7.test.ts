/**
 * @module tests/generators/cone-intersections-o7.test
 * RED/GREEN tests for REQ-GEN-016 (`cone-intersections-o7`):
 * direct face addressing `floor(phi * N / (2*pi))` + 2 adjacent faces
 * matching `cone-intersections-exhaustive` within tolerance, including wrap-around.
 */

import { describe, expect, it } from "vitest";
import { computeConeIntersectionsExhaustive } from "../../src/compute/generators/cone-intersections-exhaustive/generator.js";
import { computeConeIntersectionsO7 } from "../../src/compute/generators/cone-intersections-o7/generator.js";
import { buildEdgeTransportAtlas } from "../../src/compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../../src/compute/generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-016: cone-intersections-o7", () => {
  it("matches cone-intersections-exhaustive across multi-city wrap-around and k=0", () => {
    const degToRad = Math.PI / 180;
    // 3 cities: (0,0), (0, 1°N), (1°E, 0)
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad, 1 * degToRad, 0]),
      EARTH_RADIUS_METERS,
    );
    const raw = computeRawCones({
      cityCount: 3,
      cityNedToEcef: matrices,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 24,
    });

    const knnSelectedBySector = new Int32Array([
      1,
      2, // city 0
      0,
      2, // city 1
      0,
      1, // city 2
    ]);

    const ref = computeConeIntersectionsExhaustive({
      cityCount: 3,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: 24,
    });

    const o7 = computeConeIntersectionsO7({
      cityCount: 3,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: 24,
    });

    expect(o7.tConesMeters.length).toBe(ref.tConesMeters.length);
    for (let i = 0; i < ref.tConesMeters.length; i += 1) {
      if (Number.isFinite(ref.tConesMeters[i])) {
        expect(o7.tConesMeters[i]).toBeCloseTo(ref.tConesMeters[i], 1);
      } else {
        expect(o7.tConesMeters[i]).toBe(Number.POSITIVE_INFINITY);
      }
    }

    const o7ZeroK = computeConeIntersectionsO7({
      cityCount: 3,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 0,
      azimuthSampleCount: 24,
    });
    expect(o7ZeroK.tConesMeters[0]).toBe(Number.POSITIVE_INFINITY);
  });

  it("maintains exact parity with exhaustive on strongly irregular alpha cones (0..1.266 rad)", () => {
    const degToRad = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1.5 * degToRad, 1.5 * degToRad, 0]),
      EARTH_RADIUS_METERS,
    );
    const speedTable = computeSpeedAlphaTable({
      firstYear: 2000,
      lastYear: 2000,
      roadModeDenseIndex: 0,
      modes: [
        { code: 1, terrestrial: true },
        { code: 2, terrestrial: true },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 2000, speedKph: 108 }] },
        { modeDenseIndex: 1, points: [{ year: 2000, speedKph: 360 }] },
      ],
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: 3,
      cityNedToEcef: matrices,
      modeTerrestrial: new Uint8Array([1, 1]),
      edges: [
        {
          originIndex: 0,
          destIndex: 1,
          modeDenseIndex: 1,
          eYearBegin: 1950,
          eYearEnd: 2050,
        },
        {
          originIndex: 1,
          destIndex: 2,
          modeDenseIndex: 1,
          eYearBegin: 1950,
          eYearEnd: 2050,
        },
      ],
    });
    const raw = computeRawCones({
      cityCount: 3,
      cityNedToEcef: matrices,
      annualGlobals: speedTable.annualGlobals,
      modeAlpha: speedTable.modeAlpha,
      modeCount: speedTable.modeCount,
      yearIndex: 0,
      year: 2000,
      edgeRangesByCity: atlas.edgeRangesByCity,
      terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      terrestrialYearBegin: atlas.terrestrialYearBegin,
      terrestrialYearEnd: atlas.terrestrialYearEnd,
      terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
      coneLengthMeters: 500_000,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: 36,
    });

    const knn = new Int32Array([1, 2, 0, 2, 0, 1]);
    const ref = computeConeIntersectionsExhaustive({
      cityCount: 3,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: 36,
    });
    const o7 = computeConeIntersectionsO7({
      cityCount: 3,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: 36,
    });

    for (let i = 0; i < ref.tConesMeters.length; i += 1) {
      if (Number.isFinite(ref.tConesMeters[i])) {
        expect(o7.tConesMeters[i]).toBeCloseTo(ref.tConesMeters[i], 1);
      } else {
        expect(o7.tConesMeters[i]).toBe(Number.POSITIVE_INFINITY);
      }
    }
  });

  it("skips clipping shallow cones against engulfed steeper cones when ignoreSteeperEngulfed is true", () => {
    const matrices = buildStaticCityMatrices(new Float32Array([0, 0, 0.01, 0]));
    const N = 12;
    const L = 400_000;
    const shallowAlpha = 0.4;
    const steepAlpha = 1.25;
    const rawConeRimEcef = new Float32Array(2 * N * 4);
    const coneAlphaByRay = new Float32Array(2 * N);
    for (let c = 0; c < 2; c += 1) {
      const alpha = c === 0 ? shallowAlpha : steepAlpha;
      const cosA = Math.cos(alpha);
      const sinA = Math.sin(alpha);
      const mb = c * 16;
      for (let r = 0; r < N; r += 1) {
        coneAlphaByRay[c * N + r] = alpha;
        const th = (r * Math.PI * 2) / N;
        const vx = L * cosA * Math.cos(th);
        const vy = L * cosA * Math.sin(th);
        const vz = L * sinA;
        const idx = (c * N + r) * 4;
        rawConeRimEcef[idx + 0] =
          matrices[mb + 0] * vx +
          matrices[mb + 4] * vy +
          matrices[mb + 8] * vz +
          matrices[mb + 12];
        rawConeRimEcef[idx + 1] =
          matrices[mb + 1] * vx +
          matrices[mb + 5] * vy +
          matrices[mb + 9] * vz +
          matrices[mb + 13];
        rawConeRimEcef[idx + 2] =
          matrices[mb + 2] * vx +
          matrices[mb + 6] * vy +
          matrices[mb + 10] * vz +
          matrices[mb + 14];
        rawConeRimEcef[idx + 3] = 1;
      }
    }

    const res = computeConeIntersectionsO7({
      cityCount: 2,
      cityNedToEcef: matrices,
      rawConeRimEcef,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: N,
      coneAlphaByRay,
      ignoreSteeperEngulfed: true,
    });

    for (let r = 0; r < N; r += 1) {
      expect(res.tConesMeters[r]).toBe(Number.POSITIVE_INFINITY);
    }
  });

  it("bounds flat 0-deg cones to the d/2 Voronoi half-plane toward neighbors", () => {
    const matrices = buildStaticCityMatrices(new Float32Array([0, 0, 0.02, 0]));
    const N = 12;
    const L = 400_000;
    const rawConeRimEcef = new Float32Array(2 * N * 4);
    const coneAlphaByRay = new Float32Array(2 * N);
    for (let c = 0; c < 2; c += 1) {
      const alpha = c === 0 ? 0 : 1.3;
      const cosA = Math.cos(alpha);
      const sinA = Math.sin(alpha);
      const mb = c * 16;
      for (let r = 0; r < N; r += 1) {
        coneAlphaByRay[c * N + r] = alpha;
        const th = (r * Math.PI * 2) / N;
        const vx = L * cosA * Math.cos(th);
        const vy = L * cosA * Math.sin(th);
        const vz = L * sinA;
        const idx = (c * N + r) * 4;
        rawConeRimEcef[idx + 0] =
          matrices[mb + 0] * vx +
          matrices[mb + 4] * vy +
          matrices[mb + 8] * vz +
          matrices[mb + 12];
        rawConeRimEcef[idx + 1] =
          matrices[mb + 1] * vx +
          matrices[mb + 5] * vy +
          matrices[mb + 9] * vz +
          matrices[mb + 13];
        rawConeRimEcef[idx + 2] =
          matrices[mb + 2] * vx +
          matrices[mb + 6] * vy +
          matrices[mb + 10] * vz +
          matrices[mb + 14];
        rawConeRimEcef[idx + 3] = 1;
      }
    }

    const res = computeConeIntersectionsO7({
      cityCount: 2,
      cityNedToEcef: matrices,
      rawConeRimEcef,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: N,
      coneAlphaByRay,
      ignoreSteeperEngulfed: true,
    });

    // Ray r=3 points East (toward city 1 at 0.02 rad ≈ 127.4 km -> d/2 ≈ 63.7 km)
    expect(res.tConesMeters[3]).toBeGreaterThan(50_000);
    expect(res.tConesMeters[3]).toBeLessThan(80_000);
    // Ray r=9 points West (away from city 1) -> remains unbounded
    expect(res.tConesMeters[9]).toBe(Number.POSITIVE_INFINITY);
  });
});
