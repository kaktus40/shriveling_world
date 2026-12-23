/**
 * @module tests/data/validation.test
 * RED/GREEN tests for L5-VALIDATION (REQ-DATA-003, REQ-DATA-005, REQ-DATA-006,
 * REQ-DATA-007): strict structural/referential validation, int32 cityCode uniqueness,
 * unique terrestrial road mode, duplicate speed-year rejection, and enrichment refs.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyDatasetCsvs } from "../../src/core/data/csv-parser.js";
import { validateDataset } from "../../src/core/data/validation.js";

function makeValidFiles(overrides: Partial<Record<string, string>> = {}) {
  return [
    {
      name: "cities.csv",
      content:
        overrides.cities ??
        "cityCode,cityName,latitude,longitude,radius\n1,Paris,48.8566,2.3522,\n2,Lyon,45.764,4.8357,5\n",
    },
    {
      name: "modes.csv",
      content:
        overrides.modes ??
        "name,code,terrestrial\nRoad,1,1\nRail,2,1\nAir,3,0\n",
    },
    {
      name: "speeds.csv",
      content:
        overrides.speeds ??
        "year,transportModeCode,speedKPH\n1950,1,40\n1950,2,100\n2000,3,800\n",
    },
    {
      name: "network.csv",
      content:
        overrides.network ??
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,1,2,2\n1980,2010,1,2,3\n",
    },
    ...(overrides.enrichment
      ? [{ name: "enrichment.csv", content: overrides.enrichment }]
      : []),
  ];
}

describe("REQ-DATA-005 & REQ-DATA-003: strict structural and referential validation", () => {
  it("validates a complete dataset and the real datasets/19 bundle", () => {
    const valid = validateDataset(classifyDatasetCsvs(makeValidFiles()));
    expect(valid.cities).toHaveLength(2);
    expect(valid.roadModeCode).toBe(1);
    expect(valid.edges).toHaveLength(2);

    const base = resolve(process.cwd(), "datasets/19");
    const realFiles = [
      "cities_v02.csv",
      "population_v01.csv",
      "transport_mode_speed_v01.csv",
      "transport_modes_v01.csv",
      "transport_network_v01.csv",
    ].map((name) => ({
      name,
      content: readFileSync(resolve(base, name), "utf8"),
    }));

    const validatedReal = validateDataset(classifyDatasetCsvs(realFiles));
    expect(validatedReal.cities.length).toBeGreaterThan(10);
    expect(validatedReal.roadModeCode).toBe(7);
  });

  it("rejects duplicate or non-int32 cityCode with exact diagnostics", () => {
    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            cities:
              "cityCode,cityName,latitude,longitude\n1,Paris,48.85,2.35\n1,Dup,45.76,4.83\n",
          }),
        ),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            file: "cities.csv",
            line: 3,
            column: "cityCode",
            value: "1",
          }),
        ]),
      }),
    );

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            cities:
              "cityCode,cityName,latitude,longitude\n3000000000,Overflow,48.85,2.35\n",
          }),
        ),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
      }),
    );
  });

  it("rejects missing or non-terrestrial road mode", () => {
    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            modes: "name,code,terrestrial\nRail,2,1\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            modes: "name,code,terrestrial\nroad,1,0\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));
  });

  it("rejects unknown city/mode references in network, speeds, and enrichments", () => {
    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            network:
              "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,1,999,2\n",
          }),
        ),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            file: "network.csv",
            line: 2,
            column: "cityCodeDes",
            value: "999",
          }),
        ]),
      }),
    );

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            speeds: "year,transportModeCode,speedKPH\n1950,99,50\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            enrichment: "cityCode,pop\n999,1000\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));
  });

  it("rejects duplicate (mode, year) speed entries and duplicate enrichment keys", () => {
    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            speeds: "year,transportModeCode,speedKPH\n1950,1,40\n1950,1,50\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            enrichment: "cityCode,year,pop\n1,2010,100\n1,2010,200\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));
  });

  it("rejects out-of-range coordinates, negative radius, non-positive speed, and eYearEnd < eYearBegin", () => {
    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            cities: "cityCode,cityName,latitude,longitude\n1,Paris,95,2.35\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            cities:
              "cityCode,cityName,latitude,longitude,radius\n1,Paris,48.85,2.35,-2\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            speeds: "year,transportModeCode,speedKPH\n1950,1,0\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));

    expect(() =>
      validateDataset(
        classifyDatasetCsvs(
          makeValidFiles({
            network:
              "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n2000,1990,1,2,2\n",
          }),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "DATASET_INVALID" }));
  });

  it("supports lenient mode for historical datasets (NA radius, orphan refs, empty eYearBegin, auxiliary CSVs)", () => {
    const classified = classifyDatasetCsvs(
      [
        ...makeValidFiles({
          cities:
            "cityCode,cityName,latitude,longitude,radius\n1,Paris,48.8566,2.3522,NA\n2,Lyon,45.764,4.8357,5\n",
          speeds:
            "year,transportModeCode,speedKPH,notes\n1950,1,40\n1950,2,100;rail note\n",
          network:
            "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n,,1,2,2\n1960,,1,999,2\n",
          enrichment: "cityCode,pop\n1,2200000\n999,1000\n",
        }),
        { name: "aux_no_citycode.csv", content: "foo,bar\n1,2\n" },
      ],
      undefined,
      { lenient: true },
    );

    const validated = validateDataset(classified, { lenient: true });
    expect(validated.cities[0].radius).toBeUndefined();
    expect(validated.edges.length).toBe(1);
    expect(validated.edges[0].eYearBegin).toBe(1950);
    expect(validated.enrichments[0].rows.length).toBe(1);
    expect(validated.warnings?.length).toBe(4);
    expect(validated.warnings?.map((w) => w.column)).toEqual([
      "speedKPH",
      "eYearBegin",
      "cityCodeDes",
      "cityCode",
    ]);
  });
});
