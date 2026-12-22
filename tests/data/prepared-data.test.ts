/**
 * @module tests/data/prepared-data.test
 * RED/GREEN tests for REQ-DATA-006 & REQ-DATA-011:
 * deterministic byte-equivalent SoA `preparedData` sorted by cityCode,
 * radian/m-s normalization, `eYearEnd` defaulting to `lastYear`, and raw CSV release.
 */

import { describe, expect, it } from "vitest";
import { classifyDatasetCsvs } from "../../src/core/data/csv-parser.js";
import { prepareDataset } from "../../src/core/data/preparation.js";
import { validateDataset } from "../../src/core/data/validation.js";

function buildSampleSources() {
  return [
    {
      name: "cities.csv",
      content:
        "cityCode,cityName,latitude,longitude\n20,Lyon,45.764,4.8357\n10,Paris,48.8566,2.3522\n",
    },
    {
      name: "modes.csv",
      content: "name,code,terrestrial\nAir,10,0\nRoad,2,1\n",
    },
    {
      name: "speeds.csv",
      content: "year,transportModeCode,speedKPH\n1950,2,40\n2000,10,800\n",
    },
    {
      name: "network.csv",
      content:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1960,,10,20,2\n1970,1990,20,10,10\n",
    },
  ];
}

describe("REQ-DATA-006: deterministic compact preparedData", () => {
  it("sorts cities by cityCode asc, modes by code asc, converts to radians, and defaults empty eYearEnd to lastYear", () => {
    const validated = validateDataset(
      classifyDatasetCsvs(buildSampleSources()),
    );
    const preparedA = prepareDataset(validated);
    const preparedB = prepareDataset(validated);

    // Cities sorted: 10 (Paris) then 20 (Lyon)
    expect(Array.from(preparedA.cityCodes)).toEqual([10, 20]);
    expect(preparedA.cityNames).toEqual(["Paris", "Lyon"]);
    expect(preparedA.cityIndexByCode.get(10)).toBe(0);
    expect(preparedA.cityIndexByCode.get(20)).toBe(1);

    // Radians check
    expect(preparedA.cityLonLatRadians[0]).toBeCloseTo(
      (2.3522 * Math.PI) / 180,
      5,
    );
    expect(preparedA.cityLonLatRadians[1]).toBeCloseTo(
      (48.8566 * Math.PI) / 180,
      5,
    );

    // Modes sorted by code: 2 (Road, dense 0) then 10 (Air, dense 1)
    expect(Array.from(preparedA.modeCodes)).toEqual([2, 10]);
    expect(preparedA.roadDenseIndex).toBe(0);

    // Year span: firstYear 1950, lastYear 2000; empty eYearEnd -> 2000
    expect(preparedA.yearSpan).toEqual({
      firstYear: 1950,
      lastYear: 2000,
      yearCount: 51,
    });
    expect(Array.from(preparedA.edgeYearEnds)).toEqual([2000, 1990]);

    // Byte-equivalent determinism
    expect(Buffer.from(preparedA.cityLonLatRadians.buffer)).toEqual(
      Buffer.from(preparedB.cityLonLatRadians.buffer),
    );
    expect(Buffer.from(preparedA.edgeOriginIndexes.buffer)).toEqual(
      Buffer.from(preparedB.edgeOriginIndexes.buffer),
    );
  });
});

describe("REQ-DATA-011: raw CSV text release", () => {
  it("releases raw CSV inputs after preparation unless debug retention is enabled", () => {
    const rawInputs = buildSampleSources();
    const prepared = prepareDataset(
      validateDataset(classifyDatasetCsvs(rawInputs)),
      { rawCsvInputs: rawInputs, retainRawCsvForDebug: false },
    );
    expect(prepared.retainedRawCsvBytes).toBe(0);

    const retained = prepareDataset(
      validateDataset(classifyDatasetCsvs(rawInputs)),
      { rawCsvInputs: rawInputs, retainRawCsvForDebug: true },
    );
    expect(retained.retainedRawCsvBytes).toBeGreaterThan(0);
  });
});
