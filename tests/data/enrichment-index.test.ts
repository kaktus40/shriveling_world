/**
 * @module tests/data/enrichment-index.test
 * RED/GREEN tests for REQ-GEN-003: compact CSR enrichment index sorted by filename
 * without heavyweight per-city class instances.
 */

import { describe, expect, it } from "vitest";
import { classifyDatasetCsvs } from "../../src/core/data/csv-parser.js";
import {
  buildEnrichmentIndex,
  getCityEnrichmentRows,
} from "../../src/core/data/enrichment-index.js";
import { prepareDataset } from "../../src/core/data/preparation.js";
import { validateDataset } from "../../src/core/data/validation.js";

describe("REQ-GEN-003: compact CSR enrichment index", () => {
  it("sorts enrichment tables by filename and indexes rows by dense cityIndex in CSR arrays", () => {
    const files = [
      {
        name: "cities.csv",
        content:
          "cityCode,cityName,latitude,longitude\n20,Lyon,45.76,4.83\n10,Paris,48.85,2.35\n",
      },
      {
        name: "modes.csv",
        content: "name,code,terrestrial\nRoad,1,1\n",
      },
      {
        name: "speeds.csv",
        content: "year,transportModeCode,speedKPH\n1950,1,40\n",
      },
      {
        name: "network.csv",
        content:
          "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,10,20,1\n",
      },
      {
        name: "z_extra.csv",
        content: "cityCode,tag\n10,capital\n",
      },
      {
        name: "a_pop.csv",
        content: "cityCode,year,pop\n20,2010,500000\n20,2020,520000\n",
      },
    ];

    const validated = validateDataset(classifyDatasetCsvs(files));
    const prepared = prepareDataset(validated);
    const index = buildEnrichmentIndex(
      validated.enrichments,
      prepared.cityIndexByCode,
      prepared.cityCodes.length,
    );

    expect(index.tables.map((t) => t.fileName)).toEqual([
      "a_pop.csv",
      "z_extra.csv",
    ]);

    // cityCode 10 -> cityIndex 0 (Paris): 0 rows in a_pop.csv, 1 row in z_extra.csv
    const parisPop = getCityEnrichmentRows(index, 0, 0);
    const parisTag = getCityEnrichmentRows(index, 1, 0);
    expect(parisPop).toHaveLength(0);
    expect(parisTag).toEqual([["10", "capital"]]);

    // cityCode 20 -> cityIndex 1 (Lyon): 2 rows in a_pop.csv
    const lyonPop = getCityEnrichmentRows(index, 0, 1);
    expect(lyonPop).toEqual([
      ["20", "2010", "500000"],
      ["20", "2020", "520000"],
    ]);
  });
});
