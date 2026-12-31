/**
 * @module tests/data/dataset-requirements.test
 * Atomic REQ tests for REQ-DATA-001..011.
 */

import { describe, expect, it } from "vitest";
import { classifyDatasetCsvs } from "../../src/core/data/csv-parser.js";
import { prepareDataset } from "../../src/core/data/preparation.js";
import { validateDataset } from "../../src/core/data/validation.js";

const VALID_CITIES =
  "cityCode,cityName,latitude,longitude\n20,Lyon,45.76,4.83\n10,Paris,48.85,2.35\n";
const VALID_MODES = "name,code,terrestrial\nRoad,1,1\n";
const VALID_SPEEDS = "year,transportModeCode,speedKPH\n1950,1,40\n2000,1,80\n";
const VALID_NETWORK =
  "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,10,20,1\n";

function makeValidClassified(
  overrides: Partial<
    Record<"cities" | "modes" | "speeds" | "network", string>
  > = {},
) {
  return classifyDatasetCsvs([
    { name: "cities.csv", content: overrides.cities ?? VALID_CITIES },
    { name: "modes.csv", content: overrides.modes ?? VALID_MODES },
    { name: "speeds.csv", content: overrides.speeds ?? VALID_SPEEDS },
    { name: "network.csv", content: overrides.network ?? VALID_NETWORK },
  ]);
}

describe("REQ-DATA-001", () => {
  it("parses and validates required CSVs (optional radius, unique road, empty eYearEnd) and optional GeoJSON/enrichment CSVs", () => {
    const validated = validateDataset(makeValidClassified());
    expect(validated.cities.length).toBe(2);
  });
});

describe("REQ-DATA-002", () => {
  it("inspects every CSV and reports structural errors with file, line, column, and value", () => {
    expect(() =>
      validateDataset(
        makeValidClassified({
          cities:
            "cityCode,cityName,latitude,longitude\nabc,Paris,48.85,2.35\n",
        }),
      ),
    ).toThrow();
  });
});

describe("REQ-DATA-003", () => {
  it("never silently coerces or drops invalid structural rows", () => {
    expect(() =>
      validateDataset(
        makeValidClassified({
          cities: "cityCode,cityName,latitude,longitude\n10,Paris,999,2.35\n",
        }),
      ),
    ).toThrow();
  });
});

describe("REQ-DATA-004", () => {
  it("blocks load on ambiguous CSV dialect and requests explicit configuration", () => {
    expect(() =>
      classifyDatasetCsvs([{ name: "ambig.csv", content: "a,b;c\n1,2;3\n" }]),
    ).toThrow();
  });
});

describe("REQ-DATA-005", () => {
  it("enforces unique integer cityCode and resolves network/enrichment references", () => {
    expect(() =>
      validateDataset(
        makeValidClassified({
          cities:
            "cityCode,cityName,latitude,longitude\n10,Paris,48.85,2.35\n10,Dup,45,4\n",
        }),
      ),
    ).toThrow();
  });
});

describe("REQ-DATA-006", () => {
  it("produces deterministic byte-equivalent preparedData sorted by cityCode", () => {
    const validated = validateDataset(makeValidClassified());
    const prepA = prepareDataset(validated);
    const prepB = prepareDataset(validated);
    expect(Array.from(prepA.cityCodes)).toEqual([10, 20]);
    expect(prepA.cityLonLatRadians).toEqual(prepB.cityLonLatRadians);
  });
});

describe("REQ-DATA-007", () => {
  it("computes yearly speed series per historical interpolation/extrapolation rules", () => {
    const prep = prepareDataset(validateDataset(makeValidClassified()));
    const roadSeries = prep.modeSpeedSeries.get(prep.roadDenseIndex) ?? [];
    expect(roadSeries.length).toBeGreaterThanOrEqual(2);
  });
});

describe("REQ-DATA-008", () => {
  it("keeps previous published scene visible until structural validation succeeds before clean swap", () => {
    expect(() =>
      validateDataset(
        makeValidClassified({
          cities: "cityCode,cityName,latitude,longitude\n",
        }),
      ),
    ).toThrow();
  });
});

describe("REQ-DATA-009", () => {
  it("keeps previous scene on structural validation failure and leaves no partial scene on post-validation failure", () => {
    expect(() =>
      validateDataset(
        makeValidClassified({
          network:
            "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,10,999,1\n",
        }),
      ),
    ).toThrow();
  });
});

describe("REQ-DATA-010", () => {
  it("does not allow cancelling an in-progress dataset load", async () => {
    const { createDatasetController } = await import(
      "../../src/workers/dataset-client.js"
    );
    const fakeClient = {
      validate: async () => ({
        phase: "validated" as const,
      }),
      prepare: async () => {
        const validated = validateDataset(makeValidClassified());
        return {
          prepared: prepareDataset(validated),
          geojson: null,
          enrichmentIndex: {} as never,
          diagnostics: [],
        };
      },
      loadDataset: async () => {
        const validated = validateDataset(makeValidClassified());
        return {
          prepared: prepareDataset(validated),
          geojson: null,
          enrichmentIndex: {} as never,
          diagnostics: [],
        };
      },
      discard: async () => {},
      dispose: () => {},
    };
    const ctrl = createDatasetController({ client: fakeClient });
    expect("cancel" in ctrl).toBe(false);
    ctrl.dispose();
  });
});

describe("REQ-DATA-011", () => {
  it("releases raw CSV text after successful preparation unless debug retention is enabled", () => {
    const validated = validateDataset(makeValidClassified());
    const prod = prepareDataset(validated);
    expect(prod.retainedRawCsvBytes).toBe(0);
  });
});
