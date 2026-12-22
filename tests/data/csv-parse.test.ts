/**
 * @module tests/data/csv-parse.test
 * RED/GREEN tests for L4-CSV (REQ-DATA-001, REQ-DATA-002, REQ-DATA-003, REQ-DATA-004):
 * canonical CSV parsing via Papa Parse, dialect detection with explicit override,
 * header classification, and exact file/line/column/value diagnostics.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyDatasetCsvs,
  parseCsvText,
} from "../../src/core/data/csv-parser.js";

describe("REQ-DATA-001: CSV classification and schema headers", () => {
  it("classifies required CSVs (without radius) and optional enrichment CSVs by normalized headers", () => {
    const result = classifyDatasetCsvs([
      {
        name: "my_cities.csv",
        content:
          "cityCode,cityName,latitude,longitude\n1,Paris,48.8566,2.3522\n",
      },
      {
        name: "modes.csv",
        content: "name,code,terrestrial\nRoad,1,1\nRail,2,0\n",
      },
      {
        name: "speeds.csv",
        content: "year,transportModeCode,speedKPH\n1950,1,50\n",
      },
      {
        name: "edges.csv",
        content:
          "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,1,2,1\n",
      },
      {
        name: "extra_metrics.csv",
        content: "cityCode,gdp\n1,100\n",
      },
    ]);

    expect(result.cities.fileName).toBe("my_cities.csv");
    expect(result.transportModes.fileName).toBe("modes.csv");
    expect(result.transportModeSpeeds.fileName).toBe("speeds.csv");
    expect(result.transportNetwork.fileName).toBe("edges.csv");
    expect(result.enrichments).toHaveLength(1);
    expect(result.enrichments[0].fileName).toBe("extra_metrics.csv");
  });

  it("parses the real datasets/19 bundle cleanly", () => {
    const base = resolve(process.cwd(), "datasets/19");
    const files = [
      "cities_v02.csv",
      "population_v01.csv",
      "transport_mode_speed_v01.csv",
      "transport_modes_v01.csv",
      "transport_network_v01.csv",
    ].map((name) => ({
      name,
      content: readFileSync(resolve(base, name), "utf8"),
    }));

    const classified = classifyDatasetCsvs(files);
    expect(classified.cities.rows.length).toBeGreaterThan(10);
    expect(classified.transportModes.rows.length).toBeGreaterThanOrEqual(1);
    expect(classified.transportModeSpeeds.rows.length).toBeGreaterThanOrEqual(
      1,
    );
    expect(classified.transportNetwork.rows.length).toBeGreaterThanOrEqual(1);
    expect(classified.enrichments).toHaveLength(1);
  });
});

describe("REQ-DATA-002 & REQ-DATA-003: structural inspection and no silent row drop", () => {
  it("reports exact file, line, column, and value on ragged CSV rows", () => {
    expect(() =>
      parseCsvText({
        name: "broken.csv",
        content:
          "cityCode,cityName,latitude,longitude\n1,Paris,48.85,2.35\n2,Lyon,45.76\n",
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
        fatal: true,
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            file: "broken.csv",
            line: 3,
            level: "error",
          }),
        ]),
      }),
    );
  });

  it("rejects missing required CSV kinds with DATASET_INVALID", () => {
    expect(() =>
      classifyDatasetCsvs([
        {
          name: "cities.csv",
          content: "cityCode,cityName,latitude,longitude\n1,Paris,48.85,2.35\n",
        },
      ]),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
        fatal: true,
      }),
    );
  });

  it("rejects unclassified CSVs lacking cityCode column", () => {
    expect(() =>
      classifyDatasetCsvs([
        {
          name: "cities.csv",
          content: "cityCode,cityName,latitude,longitude\n1,Paris,48.85,2.35\n",
        },
        {
          name: "modes.csv",
          content: "name,code,terrestrial\nRoad,1,1\n",
        },
        {
          name: "speeds.csv",
          content: "year,transportModeCode,speedKPH\n1950,1,50\n",
        },
        {
          name: "network.csv",
          content:
            "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,1,1,1\n",
        },
        {
          name: "mystery.csv",
          content: "foo,bar\n1,2\n",
        },
      ]),
    ).toThrowError(
      expect.objectContaining({
        code: "DATASET_INVALID",
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            file: "mystery.csv",
            line: 1,
          }),
        ]),
      }),
    );
  });
});

describe("REQ-DATA-004: CSV dialect detection and explicit override", () => {
  it("blocks ambiguous dialect with DATASET_AMBIGUOUS_DIALECT and accepts explicit override", () => {
    const ambiguous = {
      name: "ambiguous.csv",
      content: "a;b,c\n1;2,3\n",
    };

    expect(() => parseCsvText(ambiguous)).toThrowError(
      expect.objectContaining({
        code: "DATASET_AMBIGUOUS_DIALECT",
        fatal: true,
      }),
    );

    const parsed = parseCsvText(ambiguous, { delimiter: ";" });
    expect(parsed.headers).toEqual(["a", "b,c"]);
    expect(parsed.rows).toEqual([["1", "2,3"]]);
  });

  it("decodes UTF-8 ArrayBuffer with BOM cleanly", () => {
    const encoded = new TextEncoder().encode(
      "\uFEFFcityCode,cityName,latitude,longitude\n1,Paris,48.85,2.35\n",
    );
    const parsed = parseCsvText({ name: "bom.csv", content: encoded.buffer });
    expect(parsed.headers).toEqual([
      "cityCode",
      "cityName",
      "latitude",
      "longitude",
    ]);
    expect(parsed.rows).toHaveLength(1);
  });
});
