/**
 * L10 TDD tests for edge-transport-atlas (REQ-GEN-011).
 * Verifies deterministic origin-grouped sorted records, city ranges, azimuth
 * and theta precomputation, packed years, validation, and the real 19 dataset.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cityLonLatFromPrepared } from "../../src/compute/city-lonlat";
import {
  computeEdgeTransportAtlas,
  packYears,
  unpackYearBegin,
  unpackYearEnd,
} from "../../src/compute/generators/edge-transport-atlas";
import { azimuthBitsFromRadians } from "../../src/compute/generators/knn-base";
import { computeStaticCityMatrices } from "../../src/compute/generators/static-city-matrices";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import type {
  PreparedModes,
  PreparedNetwork,
} from "../../src/core/data/prepared-data";
import { prepareDataset } from "../../src/core/data/prepared-data";

const RADIANS = Math.PI / 180;

function makeModes(
  entries: readonly [name: string, code: number, terrestrial: number][],
): PreparedModes {
  const sorted = [...entries].sort((left, right) => left[1] - right[1]);
  const code = new Int32Array(sorted.length);
  const names: string[] = [];
  const terrestrial = new Uint8Array(sorted.length);
  const indexByCode = new Map<number, number>();
  sorted.forEach(([name, modeCode, flag], index) => {
    code[index] = modeCode;
    names.push(name);
    terrestrial[index] = flag;
    indexByCode.set(modeCode, index);
  });
  return { count: sorted.length, code, names, terrestrial, indexByCode };
}

function makeNetwork(
  edges: readonly [
    ori: number,
    des: number,
    mode: number,
    begin: number,
    end: number,
  ][],
): PreparedNetwork {
  const count = edges.length;
  const cityOriIndex = new Int32Array(count);
  const cityDesIndex = new Int32Array(count);
  const modeIndex = new Int32Array(count);
  const eYearBegin = new Int32Array(count);
  const eYearEnd = new Int32Array(count);
  edges.forEach(([ori, des, mode, begin, end], index) => {
    cityOriIndex[index] = ori;
    cityDesIndex[index] = des;
    modeIndex[index] = mode;
    eYearBegin[index] = begin;
    eYearEnd[index] = end;
  });
  return { count, cityOriIndex, cityDesIndex, modeIndex, eYearBegin, eYearEnd };
}

function matricesFor(entries: readonly [number, number][]): Float64Array {
  const lonLat = new Float64Array(entries.length * 2);
  entries.forEach(([lonDeg, latDeg], index) => {
    lonLat[index * 2] = lonDeg * RADIANS;
    lonLat[index * 2 + 1] = latDeg * RADIANS;
  });
  return computeStaticCityMatrices({
    cityLonLat: lonLat,
    earthRadius: 6_371_000,
  }).cityNedToEcef;
}

describe("REQ-GEN-011 edge-transport-atlas", () => {
  it("T-REQ-GEN-011-U01 builds sorted compact records, city ranges, azimuth/theta, and packed years", () => {
    const matrices = matricesFor([
      [0, 0],
      [10, 0],
      [0, 10],
    ]);
    const modes = makeModes([
      ["Road", 7, 1],
      ["Rail", 31, 1],
    ]);
    const network = makeNetwork([
      [0, 2, 1, 1920, 1950],
      [1, 0, 0, 1900, 2000],
      [0, 1, 0, 1910, 1920],
      [0, 1, 1, 1905, 1960],
    ]);
    const result = computeEdgeTransportAtlas({
      networkEdges: network,
      modeTable: modes,
      cityNedToEcef: matrices,
    });
    const atlas = result.edgeAtlasStatic;
    const ranges = result.edgeRangesByCity;
    expect(atlas.totalEdges).toBe(4);
    expect(atlas.destinationCityIndex.length).toBe(4);
    expect(atlas.modeIndex.length).toBe(4);
    expect(atlas.azimuthBits.length).toBe(4);
    expect(atlas.azimuthRadians.length).toBe(4);
    expect(atlas.thetaRadians.length).toBe(4);
    expect(atlas.yearsPacked.length).toBe(4);
    expect(atlas.edgePairIndexes.length).toBe(4);
    // Sorted by (origin, dest, mode): origin 0 edges first.
    expect(Array.from(atlas.destinationCityIndex)).toEqual([1, 1, 2, 0]);
    expect(Array.from(atlas.modeIndex)).toEqual([0, 1, 1, 0]);
    expect(Array.from(ranges.offsets)).toEqual([0, 3, 4]);
    expect(Array.from(ranges.counts)).toEqual([3, 1, 0]);
    expect(Array.from(atlas.edgePairIndexes)).toEqual([1, 1, 2, 3]);
    expect(unpackYearBegin(atlas.yearsPacked[0] as number)).toBe(1910);
    expect(unpackYearEnd(atlas.yearsPacked[0] as number)).toBe(1920);
    expect(unpackYearBegin(atlas.yearsPacked[1] as number)).toBe(1905);
    expect(unpackYearEnd(atlas.yearsPacked[1] as number)).toBe(1960);
    // Edge 0: origin 0 [0,0] -> dest 1 [10,0], theta=10 deg, azimuth=90 deg.
    expect(atlas.thetaRadians[0]).toBeCloseTo(10 * RADIANS, 12);
    expect(atlas.azimuthRadians[0]).toBeCloseTo(Math.PI / 2, 12);
    expect(atlas.azimuthBits[0]).toBe(
      azimuthBitsFromRadians(atlas.azimuthRadians[0] as number),
    );
    // Edge 2: origin 0 -> dest 2 [0,10], azimuth=0.
    expect(atlas.azimuthRadians[2]).toBeCloseTo(0, 12);
    expect(atlas.azimuthBits[2]).toBe(0);
    expect(packYears(1900, 2000)).toBe(0x07d0076c);
    expect(unpackYearBegin(0x07d0076c)).toBe(1900);
    expect(unpackYearEnd(0x07d0076c)).toBe(2000);
  });

  it("T-REQ-GEN-011-U02 handles empty networks and rejects invalid references/years", () => {
    const matrices = matricesFor([
      [0, 0],
      [10, 0],
    ]);
    const modes = makeModes([["Road", 7, 1]]);
    const empty = computeEdgeTransportAtlas({
      networkEdges: makeNetwork([]),
      modeTable: modes,
      cityNedToEcef: matrices,
    });
    expect(empty.edgeAtlasStatic.totalEdges).toBe(0);
    expect(empty.edgeAtlasStatic.destinationCityIndex.length).toBe(0);
    expect(Array.from(empty.edgeRangesByCity.offsets)).toEqual([0, 0]);
    expect(Array.from(empty.edgeRangesByCity.counts)).toEqual([0, 0]);

    const valid = makeNetwork([[0, 1, 0, 2000, 2001]]);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: makeNetwork([[0, 5, 0, 2000, 2001]]),
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: makeNetwork([[0, 1, 4, 2000, 2001]]),
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: makeNetwork([[0, 1, 0, 2001, 2000]]),
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: makeNetwork([[0, 1, 0, -1, 2000]]),
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: { ...valid, count: 2 },
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: { ...valid, count: -1 },
        modeTable: modes,
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeEdgeTransportAtlas({
        networkEdges: valid,
        modeTable: { ...modes, terrestrial: new Uint8Array() },
        cityNedToEcef: matrices,
      }),
    ).toThrow(DataError);
  });

  it("T-REQ-GEN-011-U03 builds deterministically from the real 19 dataset", () => {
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
      earthRadius: 6_371_000,
    }).cityNedToEcef;
    const result = computeEdgeTransportAtlas({
      networkEdges: prepared.network,
      modeTable: prepared.modes,
      cityNedToEcef: matrices,
    });
    const total = result.edgeAtlasStatic.totalEdges;
    expect(total).toBe(prepared.network.count);
    let rangeTotal = 0;
    for (let city = 0; city < prepared.cities.count; city += 1) {
      rangeTotal += result.edgeRangesByCity.counts[city] as number;
    }
    expect(rangeTotal).toBe(total);
    for (let edge = 0; edge < total; edge += 1) {
      expect(
        Number.isFinite(result.edgeAtlasStatic.thetaRadians[edge] as number),
      ).toBe(true);
      expect(
        Number.isFinite(result.edgeAtlasStatic.azimuthRadians[edge] as number),
      ).toBe(true);
      expect(result.edgeAtlasStatic.modeIndex[edge]).toBeLessThan(
        prepared.modes.count,
      );
    }
    const again = computeEdgeTransportAtlas({
      networkEdges: prepared.network,
      modeTable: prepared.modes,
      cityNedToEcef: matrices,
    });
    expect(Array.from(again.edgeAtlasStatic.destinationCityIndex)).toEqual(
      Array.from(result.edgeAtlasStatic.destinationCityIndex),
    );
    expect(Array.from(again.edgeAtlasStatic.azimuthBits)).toEqual(
      Array.from(result.edgeAtlasStatic.azimuthBits),
    );
  });
});
