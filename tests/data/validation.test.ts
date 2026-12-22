/**
 * L5 TDD tests for strict structural/referential dataset validation.
 * Checks required headers, exact integer/number/flag parsing without silent
 * coercion, cityCode uniqueness, and network/speed/enrichment references.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { validateDataset } from "../../src/core/data/validation";

interface BundleFiles {
  cities?: string;
  modes?: string;
  speeds?: string;
  network?: string;
  enrichments?: Record<string, string>;
}

const BASE: Required<Omit<BundleFiles, "enrichments">> = {
  cities:
    "cityCode,cityName,latitude,longitude\n19031,Brive,45.14,1.52\n19275,Ussel,45.55,2.30\n",
  modes: "name,code,terrestrial\nRoad,7,1\nPlane,3,0\n",
  speeds: "year,transportModeCode,speedKPH\n1920,7,40\n1920,3,200\n",
  network:
    "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1996,,19031,19275,7\n",
};

function bundle(overrides: BundleFiles = {}) {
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
    ...Object.entries(overrides.enrichments ?? {}).map(([name, text]) => ({
      name,
      text,
    })),
  ];
  const classified = classifyDatasetFiles(files);
  const parsed = parseCsvFiles(files);
  return {
    classified,
    parsed,
    report: validateDataset(classified, parsed.tables),
  };
}

function diagLines(report: ReturnType<typeof validateDataset>): string[] {
  return report.diagnostics.map(
    (d) => `${d.file}:${d.line}:${d.column}:${d.value}`,
  );
}

describe("REQ-DATA-005 cityCode uniqueness and references", () => {
  it("T-REQ-DATA-005-U02 accepts a valid dataset with unique city codes and valid references", () => {
    const { report } = bundle();
    expect(report.ok).toBe(true);
    expect([...report.cityCodes]).toEqual([19031, 19275]);
    expect([...report.modeCodes]).toEqual([3, 7]);
  });

  it("T-REQ-DATA-005-U03 reports duplicate cityCode with exact file, line, column, and value", () => {
    const { report } = bundle({
      cities:
        "cityCode,cityName,latitude,longitude\n19031,Brive,45.14,1.52\n19031,Dup,45.55,2.30\n",
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]).toMatchObject({
      file: "cities_v02.csv",
      line: 3,
      column: 1,
      value: "19031",
    });
    expect(report.diagnostics[0]?.message).toMatch(/duplicate cityCode/i);
  });

  it("T-REQ-DATA-005-U04 rejects unknown cityCode references from the transport network", () => {
    const { report } = bundle({
      network:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1996,,19031,99999,7\n",
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]).toMatchObject({
      file: "transport_network_v01.csv",
      line: 2,
      column: 4,
      value: "99999",
    });
    expect(report.diagnostics[0]?.message).toMatch(/unknown cityCode/i);
  });

  it("T-REQ-DATA-005-U05 rejects unknown transportModeCode references", () => {
    const { report } = bundle({
      speeds: "year,transportModeCode,speedKPH\n1920,99,40\n",
      network:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1996,,19031,19275,99\n",
    });
    expect(report.ok).toBe(false);
    expect(diagLines(report)).toEqual([
      "transport_mode_speed_v01.csv:2:2:99",
      "transport_network_v01.csv:2:5:99",
    ]);
  });

  it("T-REQ-DATA-005-U06 rejects unknown cityCode in enrichment tables", () => {
    const { report } = bundle({
      enrichments: {
        "population_v01.csv": "cityCode,population,year\n99999,10,2010\n",
      },
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]).toMatchObject({
      file: "population_v01.csv",
      line: 2,
      column: 1,
      value: "99999",
    });
  });

  it("T-REQ-DATA-005-U07 rejects duplicate enrichment keys instead of silent overwrite", () => {
    const { report } = bundle({
      enrichments: {
        "population_v01.csv":
          "cityCode,population,year\n19031,10,2010\n19031,20,2010\n",
      },
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]?.message).toMatch(/duplicate enrichment key/i);
    expect(report.diagnostics[0]).toMatchObject({ line: 3, value: "19031" });
  });
});

describe("REQ-DATA-003 strict typed fields (no silent coercion)", () => {
  it("T-REQ-DATA-003-U03 rejects non-integer cityCode and out-of-range coordinates", () => {
    const { report } = bundle({
      cities:
        "cityCode,cityName,latitude,longitude\n19.031,Brive,45.14,1.52\n19031,BadLat,95.0,1.52\n",
    });
    expect(report.ok).toBe(false);
    expect(diagLines(report)).toEqual([
      "cities_v02.csv:2:1:19.031",
      "cities_v02.csv:3:3:95.0",
      "transport_network_v01.csv:2:4:19275",
    ]);
  });

  it("T-REQ-DATA-003-U04 rejects invalid terrestrial flags and non-finite speeds", () => {
    const { report } = bundle({
      modes: "name,code,terrestrial\nRoad,7,yes\n",
      speeds: "year,transportModeCode,speedKPH\n1920,7,NaN\n",
    });
    expect(report.ok).toBe(false);
    expect(diagLines(report)).toEqual([
      "transport_modes_v01.csv:2:3:yes",
      "transport_mode_speed_v01.csv:2:3:NaN",
    ]);
  });

  it("T-REQ-DATA-003-U05 rejects invalid year bounds in the transport network", () => {
    const { report } = bundle({
      network:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n2010,2000,19031,19275,7\n",
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]).toMatchObject({
      line: 2,
      column: 2,
      value: "2000",
    });
  });

  it("T-REQ-DATA-003-U06 reports missing required headers with first-line diagnostics", () => {
    const { report } = bundle({
      cities: "cityCode,cityName\n19031,Brive\n",
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics.map((d) => d.message)).toEqual([
      expect.stringMatching(/missing required column.*latitude/i),
      expect.stringMatching(/missing required column.*longitude/i),
    ]);
  });

  it("T-REQ-DATA-003-U07 validates the real 19-city CSV bundle without structural errors", () => {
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
      {
        name: "population_v01.csv",
        text: readFileSync(`${dir}/population_v01.csv`, "utf8") as string,
      },
    ];
    const classified = classifyDatasetFiles(files);
    const parsed = parseCsvFiles(files);
    expect(parsed.ok).toBe(true);
    const report = validateDataset(classified, parsed.tables);
    expect(report.ok).toBe(true);
  });

  it("T-REQ-DATA-003-U08 rejects integer identifiers outside int32 range during validation", () => {
    const { report } = bundle({
      cities: "cityCode,cityName,latitude,longitude\n3000000000,Big,45,1\n",
      network:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1996,,3000000000,3000000000,7\n",
    });
    expect(report.ok).toBe(false);
    expect(diagLines(report)).toContain("cities_v02.csv:2:1:3000000000");
  });

  it("T-REQ-DATA-003-U09 rejects duplicate speed year entries per transport mode", () => {
    const { report } = bundle({
      speeds:
        "year,transportModeCode,speedKPH\n1920,7,40\n1920,7,50\n1920,3,200\n",
    });
    expect(report.ok).toBe(false);
    expect(report.diagnostics[0]).toMatchObject({
      file: "transport_mode_speed_v01.csv",
      line: 3,
      column: 1,
      value: "1920",
    });
    expect(report.diagnostics[0]?.message).toMatch(/duplicate speed year/i);
  });
});
