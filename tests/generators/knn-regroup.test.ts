/**
 * @module tests/generators/knn-regroup.test
 * RED/GREEN tests for REQ-GEN-009 (`knn-topology-regroup`):
 * validates `coneSectorCount` against allowed factors of 36 and re-bins
 * `knnBasePool` while preserving spiral depth order.
 */

import { describe, expect, it } from "vitest";
import { computeConeLengthAndKnnBase } from "../../src/compute/generators/cone-length-knn-base/generator.js";
import { regroupKnnBySectorCount } from "../../src/compute/generators/knn-topology-regroup/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-009: knn-topology-regroup", () => {
  it("re-bins 36-sector knnBasePool into a factor-of-36 sector count preserving spiral order", () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0,
      0, // 0: origin
      0,
      1 * degToRad, // 1: North 1° (az 0)
      0,
      2 * degToRad, // 2: North 2° (az 0)
      1.5 * degToRad,
      0, // 3: East 1.5° (az 90°)
    ]);
    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const basePool = computeConeLengthAndKnnBase(matrices, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });

    // With coneSectorCount = 1, all cities fall into 1 sector, so city 0 order becomes distance-sorted [1, 3, 2]
    const regroup1 = regroupKnnBySectorCount({
      cityCount: basePool.cityCount,
      neighborLimit: basePool.neighborLimit,
      neighborIndexes: basePool.neighborIndexes,
      neighborDistancesRadians: basePool.neighborDistancesRadians,
      neighborAzimuthBits: basePool.neighborAzimuthBits,
      neighborCounts: basePool.neighborCounts,
      coneSectorCount: 1,
    });
    expect(Array.from(regroup1.knnSelectedBySector.slice(0, 3))).toEqual([
      1, 3, 2,
    ]);

    // With coneSectorCount = 4, North (sector 0) and East (sector 1) stay separate -> spiral [1, 3, 2]
    const regroup4 = regroupKnnBySectorCount({
      cityCount: basePool.cityCount,
      neighborLimit: basePool.neighborLimit,
      neighborIndexes: basePool.neighborIndexes,
      neighborDistancesRadians: basePool.neighborDistancesRadians,
      neighborAzimuthBits: basePool.neighborAzimuthBits,
      neighborCounts: basePool.neighborCounts,
      coneSectorCount: 4,
    });
    expect(Array.from(regroup4.knnSelectedBySector.slice(0, 3))).toEqual([
      1, 3, 2,
    ]);

    // Rejects invalid sector count (e.g. 5 is not a factor of 36)
    expect(() =>
      regroupKnnBySectorCount({
        cityCount: basePool.cityCount,
        neighborLimit: basePool.neighborLimit,
        neighborIndexes: basePool.neighborIndexes,
        neighborDistancesRadians: basePool.neighborDistancesRadians,
        neighborAzimuthBits: basePool.neighborAzimuthBits,
        neighborCounts: basePool.neighborCounts,
        coneSectorCount: 5,
      }),
    ).toThrow(/factor of 36/i);
  });
});
