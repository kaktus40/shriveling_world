/**
 * L9 TDD tests for the cone-length-knn-base generator (REQ-GEN-008).
 * Verifies exhaustive pair metrics, sector classification, deterministic
 * tie-breaks, spiral selection/truncation, coneLengthMeters, compact pool
 * output, validation, and a real prepared 19 dataset run.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cityLonLatFromPrepared } from "../../src/compute/city-lonlat";
import {
  azimuthBitsFromRadians,
  computeConeLengthKnnBase,
} from "../../src/compute/generators/knn-base";
import { computeStaticCityMatrices } from "../../src/compute/generators/static-city-matrices";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import { prepareDataset } from "../../src/core/data/prepared-data";

const RADIANS = Math.PI / 180;
const EARTH_RADIUS = 6_371_000;

function cityLonLat(entries: readonly [number, number][]): Float64Array {
  const out = new Float64Array(entries.length * 2);
  entries.forEach(([lonDeg, latDeg], index) => {
    out[index * 2] = lonDeg * RADIANS;
    out[index * 2 + 1] = latDeg * RADIANS;
  });
  return out;
}

function matricesFor(
  entries: readonly [number, number][],
  earthRadius = EARTH_RADIUS,
): Float64Array {
  return computeStaticCityMatrices({
    cityLonLat: cityLonLat(entries),
    earthRadius,
  }).cityNedToEcef;
}

describe("REQ-GEN-008 cone-length-knn-base", () => {
  it("T-REQ-GEN-008-U01 performs exhaustive scan, computes azimuth/distance, and selects spiral neighbors", () => {
    const matrices = matricesFor([
      [0, 0],
      [0, 10],
      [10, 0],
      [0, -10],
      [-10, 0],
    ]);
    const result = computeConeLengthKnnBase({
      cityNedToEcef: matrices,
      maxSectors: 4,
      neighborLimit: 4,
    });
    const pool = result.knnBasePool;
    expect(pool.cityCount).toBe(5);
    expect(pool.maxSectors).toBe(4);
    expect(pool.neighborLimit).toBe(4);
    expect(pool.counts.length).toBe(5);
    expect(pool.counts[0]).toBe(4);
    expect(pool.destinationCityIndex.length).toBe(5 * 4);
    expect(pool.distanceRadians.length).toBe(5 * 4);
    expect(pool.azimuthRadians.length).toBe(5 * 4);
    expect(pool.azimuthBits.length).toBe(5 * 4);
    expect(pool.sectorIndices.length).toBe(5 * 4);

    // Cardinal neighbors around the origin: spiral visits sectors 0..3.
    expect(Array.from(pool.destinationCityIndex.slice(0, 4))).toEqual([
      1, 2, 3, 4,
    ]);
    expect(Array.from(pool.sectorIndices.slice(0, 4))).toEqual([0, 1, 2, 3]);
    const tenDegrees = 10 * RADIANS;
    for (let slot = 0; slot < 4; slot += 1) {
      expect(pool.distanceRadians[slot]).toBeCloseTo(tenDegrees, 12);
      const azimuth = pool.azimuthRadians[slot] as number;
      expect(azimuth).toBeCloseTo((slot * Math.PI) / 2, 12);
      const expectedBits = Math.floor(
        (azimuth / (2 * Math.PI)) * 0x1_0000_0000,
      );
      expect(pool.azimuthBits[slot]).toBe(expectedBits);
    }
    // Pair max distance is 20 degrees (north-south and east-west).
    const expectedConeLength = EARTH_RADIUS * (2 * 20 * RADIANS);
    expect(result.coneLengthMeters).toBeCloseTo(expectedConeLength, 6);
    expect(result.coneLengthMeters).toBeLessThanOrEqual(EARTH_RADIUS * 0.99);

    // Every city gets a deterministic compact pool; no dense pairwise output.
    for (let city = 0; city < 5; city += 1) {
      expect(pool.counts[city]).toBe(4);
      for (let slot = 0; slot < (pool.counts[city] as number); slot += 1) {
        const offset = city * 4 + slot;
        expect(pool.destinationCityIndex[offset]).not.toBe(city);
        expect(Number.isFinite(pool.distanceRadians[offset] as number)).toBe(
          true,
        );
        expect(Number.isFinite(pool.azimuthRadians[offset] as number)).toBe(
          true,
        );
      }
    }
  });

  it("T-REQ-GEN-008-U02 interleaves sectors by depth and neighborLimit only truncates the spiral", () => {
    const matrices = matricesFor([
      [0, 0],
      [0, 5], // sector 0, near
      [0, 15], // sector 0, far
      [10, 0], // sector 1
      [0, -5], // sector 2
    ]);
    const limit3 = computeConeLengthKnnBase({
      cityNedToEcef: matrices,
      maxSectors: 4,
      neighborLimit: 3,
    });
    const limit4 = computeConeLengthKnnBase({
      cityNedToEcef: matrices,
      maxSectors: 4,
      neighborLimit: 4,
    });
    const firstThree = Array.from(
      limit4.knnBasePool.destinationCityIndex.slice(0, 3),
    );
    expect(firstThree).toEqual([1, 3, 4]);
    expect(
      Array.from(limit3.knnBasePool.destinationCityIndex.slice(0, 3)),
    ).toEqual(firstThree);
    expect(limit3.knnBasePool.counts[0]).toBe(3);
    // Depth 1 picks the second candidate of sector 0.
    expect(
      Array.from(limit4.knnBasePool.destinationCityIndex.slice(0, 4)),
    ).toEqual([1, 3, 4, 2]);
    expect(limit4.knnBasePool.counts[0]).toBe(4);
    // Requested limits above the global cap are normalized to min(N-1, 100).
    const clamped = computeConeLengthKnnBase({
      cityNedToEcef: matrices,
      maxSectors: 4,
      neighborLimit: 99,
    });
    expect(clamped.knnBasePool.neighborLimit).toBe(4);
    expect(clamped.knnBasePool.counts[0]).toBe(4);
    // Default neighborLimit is also min(N-1, 100).
    const defaults = computeConeLengthKnnBase({ cityNedToEcef: matrices });
    expect(defaults.knnBasePool.maxSectors).toBe(36);
    expect(defaults.knnBasePool.neighborLimit).toBe(4);
  });

  it("T-REQ-GEN-008-U03 applies deterministic distance, azimuthBits, and cityIndex tie-breaks", () => {
    // Equal distance and same sector (maxSectors=1): azimuthBits ascending.
    const symmetric = matricesFor([
      [0, 0],
      [10, 10], // positive azimuth ~44.5 degrees (low bits)
      [-10, 10], // azimuth ~315.5 degrees (high bits)
    ]);
    const bitsResult = computeConeLengthKnnBase({
      cityNedToEcef: symmetric,
      maxSectors: 1,
      neighborLimit: 2,
    });
    expect(
      Array.from(bitsResult.knnBasePool.destinationCityIndex.slice(0, 2)),
    ).toEqual([1, 2]);
    expect(bitsResult.knnBasePool.distanceRadians[0]).toBeCloseTo(
      bitsResult.knnBasePool.distanceRadians[1] as number,
      12,
    );
    expect(
      (bitsResult.knnBasePool.azimuthBits[0] as number) <
        (bitsResult.knnBasePool.azimuthBits[1] as number),
    ).toBe(true);

    // Same distance, azimuthBits, and sector: lower destination index first.
    const duplicates = matricesFor([
      [0, 0],
      [0, 5],
      [0, 5],
    ]);
    const duplicateResult = computeConeLengthKnnBase({
      cityNedToEcef: duplicates,
      maxSectors: 1,
      neighborLimit: 2,
    });
    expect(
      Array.from(duplicateResult.knnBasePool.destinationCityIndex.slice(0, 2)),
    ).toEqual([1, 2]);
    expect(duplicateResult.knnBasePool.azimuthBits[0]).toBe(
      duplicateResult.knnBasePool.azimuthBits[1],
    );

    // Same sector: nearest city is preferred at depth 0.
    const nearFar = matricesFor([
      [0, 0],
      [0, 10],
      [0, 5],
    ]);
    const nearFarResult = computeConeLengthKnnBase({
      cityNedToEcef: nearFar,
      maxSectors: 1,
      neighborLimit: 2,
    });
    expect(
      Array.from(nearFarResult.knnBasePool.destinationCityIndex.slice(0, 2)),
    ).toEqual([2, 1]);
  });

  it("T-REQ-GEN-008-U04 computes coneLengthMeters with clamp/small counts, validates inputs, and runs on the real 19 dataset", () => {
    const antipodal = matricesFor([
      [0, 0],
      [180, 0],
    ]);
    const clamped = computeConeLengthKnnBase({ cityNedToEcef: antipodal });
    expect(clamped.coneLengthMeters).toBeCloseTo(EARTH_RADIUS * 0.99, 6);

    const sep = 0.1;
    const sepDeg = sep / RADIANS;
    const smallAngle = computeConeLengthKnnBase({
      cityNedToEcef: matricesFor([
        [0, 0],
        [sepDeg, 0],
      ]),
    });
    expect(smallAngle.coneLengthMeters).toBeCloseTo(EARTH_RADIUS * 2 * sep, 3);
    expect(smallAngle.knnBasePool.counts[0]).toBe(1);

    const single = computeConeLengthKnnBase({
      cityNedToEcef: matricesFor([[0, 0]]),
    });
    expect(single.coneLengthMeters).toBe(0);
    expect(single.knnBasePool.cityCount).toBe(1);
    expect(single.knnBasePool.neighborLimit).toBe(0);
    expect(single.knnBasePool.counts.length).toBe(1);
    expect(single.knnBasePool.destinationCityIndex.length).toBe(0);

    const empty = computeConeLengthKnnBase({
      cityNedToEcef: new Float64Array(),
    });
    expect(empty.coneLengthMeters).toBe(0);
    expect(empty.knnBasePool.cityCount).toBe(0);
    expect(empty.knnBasePool.counts.length).toBe(0);

    expect(() =>
      computeConeLengthKnnBase({
        cityNedToEcef: new Float64Array(15),
      }),
    ).toThrow(DataError);
    const nonFinite = matricesFor([[0, 0]]);
    nonFinite[12] = Number.NaN;
    expect(() =>
      computeConeLengthKnnBase({ cityNedToEcef: nonFinite }),
    ).toThrow(DataError);
    const zeroSummit = matricesFor([[0, 0]]);
    zeroSummit[12] = 0;
    zeroSummit[13] = 0;
    zeroSummit[14] = 0;
    expect(() =>
      computeConeLengthKnnBase({ cityNedToEcef: zeroSummit }),
    ).toThrow(DataError);
    const validMatrices = matricesFor([
      [0, 0],
      [10, 0],
    ]);
    for (const maxSectors of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        computeConeLengthKnnBase({
          cityNedToEcef: validMatrices,
          maxSectors,
        }),
      ).toThrow(DataError);
    }
    for (const neighborLimit of [-1, 1.5, Number.NaN]) {
      expect(() =>
        computeConeLengthKnnBase({
          cityNedToEcef: validMatrices,
          neighborLimit,
        }),
      ).toThrow(DataError);
    }

    const dir = "datasets/19";
    const files = [
      {
        name: "cities_v02.csv",
        text: readFileSync(`${dir}/cities_v02.csv`, "utf8") as string,
      },
      {
        name: "transport_modes_v01.csv",
        text: readFileSync(`${dir}/transport_modes_v01.csv`, "utf8") as string,
      },
      {
        name: "transport_mode_speed_v01.csv",
        text: readFileSync(
          `${dir}/transport_mode_speed_v01.csv`,
          "utf8",
        ) as string,
      },
      {
        name: "transport_network_v01.csv",
        text: readFileSync(
          `${dir}/transport_network_v01.csv`,
          "utf8",
        ) as string,
      },
    ];
    const prepared = prepareDataset(
      classifyDatasetFiles(files),
      parseCsvFiles(files).tables,
    );
    const matrices = computeStaticCityMatrices({
      cityLonLat: cityLonLatFromPrepared(prepared.cities),
      earthRadius: EARTH_RADIUS,
    }).cityNedToEcef;
    const real = computeConeLengthKnnBase({ cityNedToEcef: matrices });
    expect(real.knnBasePool.cityCount).toBe(prepared.cities.count);
    expect(real.knnBasePool.neighborLimit).toBe(
      Math.min(prepared.cities.count - 1, 100),
    );
    expect(real.coneLengthMeters).toBeGreaterThan(0);
    expect(real.coneLengthMeters).toBeLessThanOrEqual(EARTH_RADIUS * 0.99);
    for (let city = 0; city < prepared.cities.count; city += 1) {
      expect(real.knnBasePool.counts[city]).toBeLessThanOrEqual(
        real.knnBasePool.neighborLimit as number,
      );
    }
    const again = computeConeLengthKnnBase({ cityNedToEcef: matrices });
    expect(Array.from(again.knnBasePool.destinationCityIndex)).toEqual(
      Array.from(real.knnBasePool.destinationCityIndex),
    );
    expect(Array.from(again.knnBasePool.distanceRadians)).toEqual(
      Array.from(real.knnBasePool.distanceRadians),
    );
  });

  it("T-REQ-GEN-008-U05 keeps bounded top-K per sector, quantizes azimuth boundaries, and validates edge inputs", () => {
    // Far-to-near scan fills the bounded heap, replaces worst entries, then
    // rejects a later farther candidate.
    const farToNear = matricesFor([
      [0, 0],
      [0, 30],
      [0, 25],
      [0, 20],
      [0, 15],
      [0, 10],
      [0, 5],
      [0, 40],
    ]);
    const bounded = computeConeLengthKnnBase({
      cityNedToEcef: farToNear,
      maxSectors: 1,
      neighborLimit: 2,
    });
    expect(
      Array.from(bounded.knnBasePool.destinationCityIndex.slice(0, 2)),
    ).toEqual([6, 5]);
    expect(bounded.knnBasePool.counts[0]).toBe(2);

    const sameDistance = computeConeLengthKnnBase({
      cityNedToEcef: matricesFor([
        [0, 0],
        [-10, 10],
        [10, 10],
      ]),
      maxSectors: 1,
      neighborLimit: 1,
    });
    expect(
      Array.from(sameDistance.knnBasePool.destinationCityIndex.slice(0, 1)),
    ).toEqual([2]);
    const duplicateTie = computeConeLengthKnnBase({
      cityNedToEcef: matricesFor([
        [0, 0],
        [0, 5],
        [0, 5],
      ]),
      maxSectors: 1,
      neighborLimit: 1,
    });
    expect(
      Array.from(duplicateTie.knnBasePool.destinationCityIndex.slice(0, 1)),
    ).toEqual([1]);

    const zeroLimit = computeConeLengthKnnBase({
      cityNedToEcef: farToNear,
      maxSectors: 1,
      neighborLimit: 0,
    });
    expect(zeroLimit.knnBasePool.neighborLimit).toBe(0);
    expect(zeroLimit.knnBasePool.counts[0]).toBe(0);
    expect(zeroLimit.knnBasePool.destinationCityIndex.length).toBe(0);
    expect(zeroLimit.coneLengthMeters).toBeGreaterThan(0);

    expect(azimuthBitsFromRadians(0)).toBe(0);
    expect(azimuthBitsFromRadians(2 * Math.PI)).toBe(0);
    expect(azimuthBitsFromRadians(-Math.PI / 2)).toBe(
      Math.floor(0.75 * 0x1_0000_0000),
    );
    expect(azimuthBitsFromRadians(Math.PI)).toBe(
      Math.floor(0.5 * 0x1_0000_0000),
    );
    expect(azimuthBitsFromRadians(3 * Math.PI)).toBe(
      Math.floor(0.5 * 0x1_0000_0000),
    );
    expect(() => azimuthBitsFromRadians(Number.NaN)).toThrow(DataError);
    expect(() => azimuthBitsFromRadians(Number.POSITIVE_INFINITY)).toThrow(
      DataError,
    );

    const oneCity = matricesFor([[0, 0]]);
    expect(() =>
      computeConeLengthKnnBase({
        cityNedToEcef: oneCity,
        maxSectors: 70_000,
      }),
    ).toThrow(DataError);
    const twoCities = matricesFor([
      [0, 0],
      [10, 0],
    ]);
    const inconsistent = Float64Array.from(twoCities);
    for (let i = 0; i < 3; i += 1) {
      const index = 16 + 12 + i;
      inconsistent[index] = (inconsistent[index] as number) * 1.5;
    }
    expect(() =>
      computeConeLengthKnnBase({ cityNedToEcef: inconsistent }),
    ).toThrow(DataError);
    const zeroBasis = Float64Array.from(twoCities);
    zeroBasis[0] = 0;
    zeroBasis[1] = 0;
    zeroBasis[2] = 0;
    expect(() =>
      computeConeLengthKnnBase({ cityNedToEcef: zeroBasis }),
    ).toThrow(DataError);
  });
});
