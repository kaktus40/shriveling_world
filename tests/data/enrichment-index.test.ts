/**
 * L6 TDD tests for the compact enrichment index.
 * Verifies strict cityCode joins, duplicate-key and unknown-city failures,
 * preserved source rows, compact CSR city lookup, unkeyed tables, and
 * deterministic file ordering.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsvFiles, parseCsvTable } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import {
  buildEnrichmentIndex,
  enrichmentRowsForCity,
} from "../../src/core/data/enrichment-index";
import { DataError } from "../../src/core/data/errors";
import { prepareDataset } from "../../src/core/data/prepared-data";

const CITIES =
  "cityCode,cityName,latitude,longitude\n19031,Brive,45.14,1.52\n19275,Ussel,45.55,2.30\n";

function prepared() {
  const files = [
    { name: "cities_v02.csv", text: CITIES },
    {
      name: "transport_modes_v01.csv",
      text: "name,code,terrestrial\nRoad,7,1\n",
    },
    {
      name: "transport_mode_speed_v01.csv",
      text: "year,transportModeCode,speedKPH\n1920,7,40\n",
    },
    {
      name: "transport_network_v01.csv",
      text: "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1925,,19031,19275,7\n",
    },
  ];
  const classified = classifyDatasetFiles(files);
  const parsed = parseCsvFiles(files);
  return prepareDataset(classified, parsed.tables);
}

function table(name: string, text: string) {
  return parseCsvTable({ name, text });
}

describe("REQ-GEN-003 enrichment-index", () => {
  it("T-REQ-GEN-003-U01 joins strictly by cityCode, preserves rows, and exposes compact city lookup", () => {
    const data = prepared();
    const population = table(
      "population_v01.csv",
      "cityCode,population,year,cityName\n19031,10,2010,Brive\n19275,20,2010,Ussel\n19031,12,2015,Brive\n",
    );
    const index = buildEnrichmentIndex(data, [population]);
    expect(index.tables.length).toBe(1);
    const tableIndex = index.tables[0];
    expect(tableIndex?.fileName).toBe("population_v01.csv");
    expect(tableIndex?.keyColumns).toEqual(["cityCode", "year"]);
    expect(tableIndex?.rows).toEqual([
      ["19031", "10", "2010", "Brive"],
      ["19275", "20", "2010", "Ussel"],
      ["19031", "12", "2015", "Brive"],
    ]);
    expect(Array.from(tableIndex?.rowCityIndex ?? [])).toEqual([0, 1, 0]);
    expect(Array.from(tableIndex?.cityRowOffsets ?? [])).toEqual([0, 2, 3]);
    expect(Array.from(tableIndex?.cityRowIndices ?? [])).toEqual([0, 2, 1]);

    const brive = enrichmentRowsForCity(index, data, 19031);
    expect(brive.map((entry) => entry.rowIndex)).toEqual([0, 2]);
    expect(brive[0]).toMatchObject({
      fileName: "population_v01.csv",
      row: ["19031", "10", "2010", "Brive"],
    });
    const ussel = enrichmentRowsForCity(index, data, 19275);
    expect(ussel.map((entry) => entry.rowIndex)).toEqual([1]);
  });

  it("T-REQ-GEN-003-U02 rejects duplicate enrichment keys instead of overwriting", () => {
    const data = prepared();
    const duplicate = table(
      "population_v01.csv",
      "cityCode,population,year\n19031,10,2010\n19031,20,2010\n",
    );
    try {
      buildEnrichmentIndex(data, [duplicate]);
      throw new Error("Expected duplicate enrichment key error");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      expect((error as DataError).code).toBe("DATASET_INVALID");
      expect((error as DataError).message).toMatch(/duplicate enrichment key/i);
    }
  });

  it("T-REQ-GEN-003-U03 rejects unknown or invalid cityCode enrichment rows", () => {
    const data = prepared();
    const unknown = table(
      "population_v01.csv",
      "cityCode,population\n99999,10\n",
    );
    expect(() => buildEnrichmentIndex(data, [unknown])).toThrow(
      /unknown cityCode 99999/i,
    );
    const invalid = table("population_v01.csv", "cityCode,population\nX,10\n");
    expect(() => buildEnrichmentIndex(data, [invalid])).toThrow(DataError);
  });

  it("T-REQ-GEN-003-U04 preserves unkeyed tables and sorts tables deterministically by filename", () => {
    const data = prepared();
    const flights = table(
      "modelled_speed_flights.csv",
      "ori name,ori code,dest name,dest code,km,Modelled speed kph\nBerlin,204296,Bonn,204299,478.9,360\n",
    );
    const population = table(
      "population.csv",
      "Index,cityCode,pop1950\n1,19031,46916\n2,19275,5000\n",
    );
    const index = buildEnrichmentIndex(data, [population, flights]);
    expect(index.tables.map((entry) => entry.fileName)).toEqual([
      "modelled_speed_flights.csv",
      "population.csv",
    ]);
    const flightIndex = index.tableByName.get("modelled_speed_flights.csv");
    expect(flightIndex?.keyColumns).toEqual([]);
    expect(Array.from(flightIndex?.rowCityIndex ?? [])).toEqual([-1]);
    expect(flightIndex?.cityRowOffsets).toBeUndefined();
    expect(flightIndex?.rows.length).toBe(1);

    const populationIndex = index.tableByName.get("population.csv");
    expect(populationIndex?.keyColumns).toEqual(["cityCode"]);
    expect(Array.from(populationIndex?.rowCityIndex ?? [])).toEqual([0, 1]);
    expect(
      enrichmentRowsForCity(index, data, 19031).map((entry) => entry.fileName),
    ).toEqual(["population.csv"]);
    expect(enrichmentRowsForCity(index, data, 99999)).toEqual([]);
  });

  it("T-REQ-GEN-003-U05 indexes the real 19-city population enrichment table", () => {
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
    const data = prepareDataset(classified, parsed.tables);
    const population = parseCsvTable({
      name: "population_v01.csv",
      text: readFileSync(`${dir}/population_v01.csv`, "utf8") as string,
    });
    const index = buildEnrichmentIndex(data, [population]);
    expect(index.tables[0]?.rows.length).toBe(population.rows.length);
    expect(enrichmentRowsForCity(index, data, 19031).length).toBeGreaterThan(0);
  });
});
