/**
 * L6 TDD tests for deterministic compact preparedData and raw CSV release.
 * Verifies sorting/dense indexing, radian and m/s normalization, eYearEnd
 * defaulting, byte-equivalent determinism, debug retention, and strict
 * preparation failures.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CsvTable } from "../../src/core/data/csv-parse";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import {
  type PreparedData,
  prepareDataset,
  retainedRawCsvBytes,
} from "../../src/core/data/prepared-data";

interface BundleFiles {
  cities?: string;
  modes?: string;
  speeds?: string;
  network?: string;
}

const BASE: Required<BundleFiles> = {
  cities:
    "cityCode,cityName,latitude,longitude,radius\n19275,Ussel,45,0.5,\n19031,Brive,1.5,45.0,10\n",
  modes: "name,code,terrestrial\nPlane,3,0\nRoad,7,1\n",
  speeds: "year,transportModeCode,speedKPH\n1920,7,36\n1930,7,72\n1920,3,360\n",
  network:
    "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1925,,19275,19031,7\n",
};

function prepare(overrides: BundleFiles = {}, retainRawCsv = false) {
  const files = [
    { name: "cities_v02.csv", text: overrides.cities ?? BASE.cities },
    { name: "transport_modes_v01.csv", text: overrides.modes ?? BASE.modes },
    {
      name: "transport_mode_speed_v01.csv",
      text: overrides.speeds ?? BASE.speeds,
    },
    {
      name: "transport_network_v01.csv",
      text: overrides.network ?? BASE.network,
    },
  ];
  const classified = classifyDatasetFiles(files);
  const parsed = parseCsvFiles(files);
  return prepareDataset(classified, parsed.tables, { retainRawCsv });
}

function snapshot(prepared: PreparedData) {
  const byte = (array: ArrayBufferView) =>
    Array.from(
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
    );
  return {
    lastYear: prepared.lastYear,
    cityCodes: Array.from(prepared.cities.cityCode),
    latitudes: byte(prepared.cities.latitudeRad),
    longitudes: byte(prepared.cities.longitudeRad),
    radii: byte(prepared.cities.radiusMeters),
    cityNames: [...prepared.cities.names],
    modeCodes: Array.from(prepared.modes.code),
    modeNames: [...prepared.modes.names],
    terrestrial: Array.from(prepared.modes.terrestrial),
    roadSeries: {
      years: Array.from(prepared.speeds.pointsByMode[1]?.years ?? []),
      speeds: byte(
        prepared.speeds.pointsByMode[1]?.speedMps ?? new Float64Array(),
      ),
    },
    edges: {
      ori: Array.from(prepared.network.cityOriIndex),
      des: Array.from(prepared.network.cityDesIndex),
      mode: Array.from(prepared.network.modeIndex),
      begin: Array.from(prepared.network.eYearBegin),
      end: Array.from(prepared.network.eYearEnd),
    },
  };
}

describe("REQ-DATA-006 deterministic preparedData", () => {
  it("T-REQ-DATA-006-U01 sorts cities/modes, converts units, assigns dense indices, and defaults eYearEnd", () => {
    const prepared = prepare();
    expect(prepared.lastYear).toBe(1930);

    expect(Array.from(prepared.cities.cityCode)).toEqual([19031, 19275]);
    expect(prepared.cities.names).toEqual(["Brive", "Ussel"]);
    expect(prepared.cities.indexByCode.get(19031)).toBe(0);
    expect(prepared.cities.indexByCode.get(19275)).toBe(1);
    expect(prepared.cities.latitudeRad[0]).toBeCloseTo(
      (1.5 * Math.PI) / 180,
      12,
    );
    expect(prepared.cities.longitudeRad[0]).toBeCloseTo(
      (45 * Math.PI) / 180,
      12,
    );
    expect(prepared.cities.radiusMeters[0]).toBe(10);
    expect(prepared.cities.radiusMeters[1]).toBe(0);

    expect(Array.from(prepared.modes.code)).toEqual([3, 7]);
    expect(prepared.modes.names).toEqual(["Plane", "Road"]);
    expect(Array.from(prepared.modes.terrestrial)).toEqual([0, 1]);
    expect(prepared.modes.indexByCode.get(3)).toBe(0);
    expect(prepared.modes.indexByCode.get(7)).toBe(1);

    const plane = prepared.speeds.pointsByMode[0];
    const road = prepared.speeds.pointsByMode[1];
    expect(Array.from(plane?.years ?? [])).toEqual([1920]);
    expect(Array.from(plane?.speedMps ?? [])).toEqual([100]);
    expect(Array.from(road?.years ?? [])).toEqual([1920, 1930]);
    expect(Array.from(road?.speedMps ?? [])).toEqual([10, 20]);

    expect(Array.from(prepared.network.cityOriIndex)).toEqual([1]);
    expect(Array.from(prepared.network.cityDesIndex)).toEqual([0]);
    expect(Array.from(prepared.network.modeIndex)).toEqual([1]);
    expect(Array.from(prepared.network.eYearBegin)).toEqual([1925]);
    expect(Array.from(prepared.network.eYearEnd)).toEqual([1930]);
    expect(prepared.network.count).toBe(1);
  });

  it("T-REQ-DATA-006-U02 treats an explicit eYearEnd as authoritative and dataset lastYear as the global maximum", () => {
    const prepared = prepare({
      network:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1925,1928,19275,19031,7\n1940,1945,19031,19275,3\n",
    });
    expect(prepared.lastYear).toBe(1945);
    expect(Array.from(prepared.network.eYearEnd)).toEqual([1928, 1945]);
  });

  it("T-REQ-DATA-006-U03 produces byte-equivalent output for the same input", () => {
    expect(snapshot(prepare())).toEqual(snapshot(prepare()));
  });

  it("T-REQ-DATA-006-U04 rejects unknown references and malformed edges after validation is bypassed", () => {
    expect(() =>
      prepare({
        network:
          "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1925,,99999,19031,7\n",
      }),
    ).toThrow(/unknown cityCode/i);
    expect(() =>
      prepare({
        network:
          "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1940,1920,19275,19031,7\n",
      }),
    ).toThrow(DataError);
    expect(() =>
      prepare({
        network:
          "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1930,,19275,19031,99\n",
      }),
    ).toThrow(/unknown transportModeCode/i);
    expect(() =>
      prepare({
        speeds: "year,transportModeCode,speedKPH\n1920,7,36\n1920,7,40\n",
      }),
    ).toThrow(/duplicate speed year/i);
  });

  it("T-REQ-DATA-006-U05 prepares the real 19-city dataset deterministically", () => {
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
    const classified = classifyDatasetFiles(files);
    const parsed = parseCsvFiles(files);
    const prepared = prepareDataset(classified, parsed.tables);
    expect(prepared.cities.count).toBeGreaterThan(0);
    expect(Array.from(prepared.cities.cityCode)).toEqual(
      Array.from(prepared.cities.cityCode).sort((a, b) => a - b),
    );
    expect(prepared.lastYear).toBe(2020);
    expect(prepared.modes.count).toBeGreaterThan(0);
    expect(prepared.network.count).toBeGreaterThan(0);
  });
});

describe("REQ-DATA-011 raw CSV text release", () => {
  it("T-REQ-DATA-011-U01 releases raw CSV text after successful preparation by default", () => {
    const prepared = prepare();
    expect(prepared.debug).toBeUndefined();
    expect(retainedRawCsvBytes(prepared)).toBe(0);
    expect(
      (prepared as unknown as Record<string, unknown>).rawCsvTables,
    ).toBeUndefined();
  });

  it("T-REQ-DATA-011-U02 retains raw CSV tables only when debug retention is explicitly enabled", () => {
    const prepared = prepare({}, true);
    expect(prepared.debug?.rawCsvTables.length).toBe(4);
    expect(retainedRawCsvBytes(prepared)).toBeGreaterThan(0);
    const table: CsvTable | undefined = prepared.debug?.rawCsvTables[0];
    expect(table?.rows.length).toBeGreaterThan(0);
  });
});
