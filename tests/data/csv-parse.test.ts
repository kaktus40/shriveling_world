/**
 * L4 TDD tests for robust CSV parsing, dialect detection, and diagnostics.
 * Enforces source line/column/value reporting, no silent row dropping,
 * and explicit configuration when the dialect is ambiguous.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsvFiles, parseCsvTable } from "../../src/core/data/csv-parse";
import {
  classifyDatasetFiles,
  REQUIRED_CSV_KINDS,
} from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";

describe("REQ-DATA-001 required and optional dataset inputs", () => {
  it("T-REQ-DATA-001-U02 classifies required CSVs, enrichments, and GeoJSON by filename", () => {
    const classified = classifyDatasetFiles([
      { name: "cities_v02.csv", text: "cityCode,cityName\n1,A\n" },
      { name: "transport_modes_v01.csv", text: "code,name\n7,Road\n" },
      {
        name: "transport_mode_speed_v01.csv",
        text: "year,speedKPH\n1920,40\n",
      },
      { name: "transport_network_v01.csv", text: "cityCodeOri\n1\n" },
      { name: "population_v01.csv", text: "cityCode,population\n1,10\n" },
      { name: "19.geojson", text: "{}" },
    ]);
    expect(REQUIRED_CSV_KINDS).toEqual([
      "cities",
      "transportModes",
      "transportModeSpeeds",
      "transportNetwork",
    ]);
    expect(classified.required).toHaveProperty("cities");
    expect(classified.required.cities?.name).toBe("cities_v02.csv");
    expect(classified.required.transportModes?.name).toBe(
      "transport_modes_v01.csv",
    );
    expect(classified.required.transportModeSpeeds?.name).toBe(
      "transport_mode_speed_v01.csv",
    );
    expect(classified.required.transportNetwork?.name).toBe(
      "transport_network_v01.csv",
    );
    expect(classified.enrichments.map((f) => f.name)).toEqual([
      "population_v01.csv",
    ]);
    expect(classified.geojson.map((f) => f.name)).toEqual(["19.geojson"]);
  });

  it("T-REQ-DATA-001-U03 rejects a missing required CSV with an explicit error", () => {
    try {
      classifyDatasetFiles([{ name: "cities_v02.csv", text: "cityCode\n1\n" }]);
      throw new Error("Expected missing required CSV error");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      expect((error as DataError).code).toBe("DATASET_INVALID");
      expect((error as DataError).message).toMatch(/transportModes/);
    }
  });

  it("T-REQ-DATA-001-U04 rejects duplicate providers for the same required CSV kind", () => {
    expect(() =>
      classifyDatasetFiles([
        { name: "cities_v02.csv", text: "cityCode\n1\n" },
        { name: "cities_v04.csv", text: "cityCode\n1\n" },
        { name: "transport_modes_v01.csv", text: "code\n7\n" },
        { name: "transport_mode_speed_v01.csv", text: "year\n1920\n" },
        { name: "transport_network_v01.csv", text: "cityCodeOri\n1\n" },
      ]),
    ).toThrow(/duplicate.*cities/i);
  });
});

describe("REQ-DATA-002 file/line/column/value diagnostics", () => {
  it("T-REQ-DATA-002-U02 reports file, line, column, and value for a short row", () => {
    const table = parseCsvTable({
      name: "cities.csv",
      text: "cityCode,cityName,latitude\n1,Paris,48.85\n2,Lyon\n3,Marseille,43.3,extra\n",
    });
    expect(table.diagnostics).toHaveLength(2);
    expect(table.diagnostics[0]).toMatchObject({
      file: "cities.csv",
      line: 3,
      column: 3,
      value: "",
    });
    expect(table.diagnostics[1]).toMatchObject({
      file: "cities.csv",
      line: 4,
      column: 4,
      value: "extra",
    });
  });

  it("T-REQ-DATA-002-U03 reports the source line after quoted embedded newlines", () => {
    const table = parseCsvTable({
      name: "cities.csv",
      text: 'cityCode,cityName\n1,"Paris,\nFrance"\n2,Lyon,bad\n',
    });
    expect(table.rows.map((row) => row.sourceLine)).toEqual([2, 4]);
    expect(table.diagnostics[0]).toMatchObject({
      file: "cities.csv",
      line: 4,
      column: 3,
      value: "bad",
    });
  });

  it("T-REQ-DATA-002-U04 reports unterminated quotes as an explicit diagnostic", () => {
    const table = parseCsvTable({
      name: "cities.csv",
      text: 'cityCode,cityName\n1,"Paris\n',
    });
    expect(table.diagnostics[0]?.message).toMatch(/quote/i);
    expect(table.diagnostics[0]?.file).toBe("cities.csv");
    expect(table.diagnostics[0]?.line).toBeGreaterThanOrEqual(2);
  });

  it("T-REQ-DATA-002-U05 rejects duplicate or empty header names", () => {
    const table = parseCsvTable({
      name: "cities.csv",
      text: "cityCode,cityCode,\n1,2,3\n",
    });
    expect(table.diagnostics.map((d) => d.message)).toEqual([
      expect.stringMatching(/duplicate header/i),
      expect.stringMatching(/empty header/i),
    ]);
    expect(table.diagnostics[0]).toMatchObject({
      line: 1,
      column: 2,
      value: "cityCode",
    });
    expect(table.diagnostics[1]).toMatchObject({
      line: 1,
      column: 3,
      value: "",
    });
  });
});

describe("REQ-DATA-003 no silent coercion or row dropping", () => {
  it("T-REQ-DATA-003-U02 preserves every source row and raw cell text", () => {
    const table = parseCsvTable({
      name: "speeds.csv",
      text: "year,speedKPH\n1920, 40 \n1930,\n,50\n",
    });
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0].values).toEqual(["1920", " 40 "]);
    expect(table.rows[0].record).toEqual({ year: "1920", speedKPH: " 40 " });
    expect(table.rows[1].values).toEqual(["1930", ""]);
    expect(table.rows[2].values).toEqual(["", "50"]);
    expect(table.diagnostics).toEqual([]);
  });
});

describe("REQ-DATA-004 ambiguous CSV dialect", () => {
  it("T-REQ-DATA-004-U02 detects a consistent comma dialect", () => {
    const table = parseCsvTable({
      name: "cities.csv",
      text: "cityCode,cityName,latitude\n1,Paris,48.85\n2,Lyon,45.76\n",
    });
    expect(table.delimiter).toBe(",");
    expect(table.header).toEqual(["cityCode", "cityName", "latitude"]);
  });

  it("T-REQ-DATA-004-U03 blocks load when dialect is ambiguous and requests explicit config", () => {
    const ambiguous = "a;b,c\n1;2,3\n4;5,6\n";
    try {
      parseCsvTable({ name: "ambiguous.csv", text: ambiguous });
      throw new Error("Expected ambiguous dialect error");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      expect((error as DataError).code).toBe("DATASET_AMBIGUOUS_DIALECT");
    }
    const explicit = parseCsvTable(
      { name: "ambiguous.csv", text: ambiguous },
      { dialect: { delimiter: ";" } },
    );
    expect(explicit.delimiter).toBe(";");
    expect(explicit.header).toEqual(["a", "b,c"]);
  });

  it("T-REQ-DATA-002-U06 parses the real 19-city CSV bundle with zero structural diagnostics", () => {
    const dir = "datasets/19";
    const files = [
      "cities_v02.csv",
      "transport_modes_v01.csv",
      "transport_mode_speed_v01.csv",
      "transport_network_v01.csv",
      "population_v01.csv",
    ].map((name) => ({ name, text: readFileSync(`${dir}/${name}`, "utf8") }));
    const outcome = parseCsvFiles(files);
    expect(outcome.ok).toBe(true);
    expect(outcome.tables.map((t) => t.rows.length)).toEqual([
      280, 2, 20, 2, 280,
    ]);
  });

  it("T-REQ-DATA-002-U07 reports exact lines for CRLF files", () => {
    const table = parseCsvTable({
      name: "crlf.csv",
      text: "a,b\r\n1,2\r\n3\r\n",
    });
    expect(table.diagnostics[0]).toMatchObject({
      line: 3,
      column: 2,
      value: "",
    });
  });

  it("T-REQ-DATA-004-U04 aggregates diagnostics across all parsed files", () => {
    const outcome = parseCsvFiles([
      { name: "a.csv", text: "x,y\n1\n" },
      { name: "b.csv", text: "p;q\n1;2;3\n", dialect: { delimiter: ";" } },
    ]);
    expect(outcome.ok).toBe(false);
    expect(
      outcome.diagnostics.map((d) => `${d.file}:${d.line}:${d.column}`),
    ).toEqual(["a.csv:2:2", "b.csv:2:3"]);
  });
});
