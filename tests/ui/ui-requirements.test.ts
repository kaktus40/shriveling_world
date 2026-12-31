/**
 * @module tests/ui/ui-requirements.test
 * Atomic REQ tests for REQ-UI-001..007 (`L21-UI-SHELL` + `L22-QUERY`).
 */

import { describe, expect, it, vi } from "vitest";
import mdsManifest from "../../src/compute/generators/time-space-anamorphosis/manifest.json" with {
  type: "json",
};
import azimuthalManifest from "../../src/compute/generators/time-space-anamorphosis-azimuthal/manifest.json" with {
  type: "json",
};
import {
  createUiShellStore,
  formatValidationReportTxt,
  groupCsvDiagnostics,
  VALID_CONE_SECTOR_COUNTS,
} from "../../src/ui/shell-state.js";
import {
  computeTimeScaleTicks,
  formatTimeScaleDuration,
} from "../../src/ui/time-scale.js";
import {
  advanceAnimationYear,
  advanceAnimationYearFloat,
} from "../../src/ui/year-animation.js";
import { createQueryController } from "../../src/workers/query-client.js";
import { createQueryWorkerHandler } from "../../src/workers/query-worker.js";

describe("REQ-UI-001", () => {
  it("provides explicit dataset and profile selection with explicit load action", () => {
    const store = createUiShellStore();
    expect(store.state.loadPhase).toBe("idle");
    expect(store.state.selectedProfile).toBe("webgpu");
    expect(store.state.selectedRenderer).toBe("three");
    expect(store.state.selectedDatasetId).toBe("19");

    store.setProfile("webgl2");
    store.setRenderer("babylon");
    store.setDatasetId("custom-ds");
    expect(store.state.selectedProfile).toBe("webgl2");
    expect(store.state.selectedRenderer).toBe("babylon");
    expect(store.state.selectedDatasetId).toBe("custom-ds");
    // Still idle until explicit load action
    expect(store.state.loadPhase).toBe("idle");
  });
});

describe("REQ-UI-002", () => {
  it("displays loading phases and grouped CSV diagnostics with file/line/column/value", () => {
    const grouped = groupCsvDiagnostics([
      {
        file: "cities.csv",
        line: 12,
        column: "lat",
        value: "95.0",
        message: "Latitude out of range",
      },
      {
        file: "cities.csv",
        line: 18,
        column: "cityCode",
        value: "abc",
        message: "Expected integer",
      },
      {
        file: "transportNetwork.csv",
        line: 4,
        column: "eYearEnd",
        value: "1800",
        message: "Invalid year range",
      },
    ]);

    expect(grouped.length).toBe(2);
    expect(grouped[0].file).toBe("cities.csv");
    expect(grouped[0].issues.length).toBe(2);
    expect(grouped[0].issues[0]).toMatchObject({
      line: 12,
      column: "lat",
      value: "95.0",
    });

    const store = createUiShellStore();
    store.setLoadPhase("validating");
    expect(store.state.loadPhase).toBe("validating");
    store.setErrorDiagnostics([
      {
        file: "cities.csv",
        line: 12,
        column: "lat",
        value: "95.0",
        message: "Latitude out of range",
      },
    ]);
    expect(store.state.loadPhase).toBe("error");
    expect(store.state.diagnostics[0].file).toBe("cities.csv");

    const report = formatValidationReportTxt(
      "World_1M",
      grouped,
      "2026-12-23T12:00:00.000Z",
    );
    expect(report).toContain("Dataset Validation Report: World_1M");
    expect(report).toContain("Files with issues: 2");
    expect(report).toContain("Total issues: 3");
    expect(report).toContain("=== cities.csv (2 issue(s)) ===");
    expect(report).toContain(
      "Line 12 | Column: lat | Value: 95.0 | Latitude out of range",
    );
    expect(report).toContain("=== transportNetwork.csv (1 issue(s)) ===");
  });
});

describe("REQ-UI-003", () => {
  it("tracks layer visibility state for countries, cones, curves, cities, and labels", () => {
    const store = createUiShellStore();
    expect(store.state.controls.visibility).toEqual({
      countries: false,
      cones: true,
      curves: true,
      cities: true,
      labels: true,
    });
    store.updateControls({
      visibility: { ...store.state.controls.visibility, cones: false },
    });
    expect(store.state.controls.visibility.cones).toBe(false);
    expect(store.state.controls.visibility.countries).toBe(false);
  });
});

describe("REQ-UI-004", () => {
  it("provides year, projection, cone, curve, country, and visibility controls with bounded defaults", () => {
    expect(VALID_CONE_SECTOR_COUNTS).toEqual([1, 2, 3, 4, 6, 9, 12, 18, 36]);
    const store = createUiShellStore({
      firstYear: 1960,
      lastYear: 2020,
      neighborLimit: 50,
    });
    expect(store.state.controls.kSelectedNeighbor).toBe(36);
    expect(store.state.controls.coneRestrictionMode).toBe(
      "countries-and-cones",
    );

    store.updateControls({
      year: 2050,
      projectionPercent: 150,
      kSelectedNeighbor: 80,
      coneSectorCount: 7, // invalid, snaps to nearest valid factor of 36
      countryExtrusion: -10,
    });

    expect(store.state.controls.year).toBe(2020);
    expect(store.state.controls.projectionPercent).toBe(100);
    expect(store.state.controls.kSelectedNeighbor).toBe(50);
    expect(VALID_CONE_SECTOR_COUNTS).toContain(
      store.state.controls.coneSectorCount,
    );
    expect(store.state.controls.countryExtrusion).toBe(0);

    store.updateControls({ countryExtrusion: 120 });
    expect(store.state.controls.countryExtrusion).toBe(90);
  });
});

describe("REQ-UI-005", () => {
  it("shows compact hover tooltip without camera move, selects on click, and moves camera only on explicit focus", () => {
    const store = createUiShellStore();
    store.setHoveredCity({ cityCode: 101, name: "Paris" });
    expect(store.state.hoveredCity?.name).toBe("Paris");
    expect(store.state.cameraFocusCount).toBe(0);

    store.selectCity(101);
    expect(store.state.selectedCityCode).toBe(101);
    expect(store.state.cameraFocusCount).toBe(0);

    store.focusSelectedCity();
    expect(store.state.cameraFocusCount).toBe(1);
    expect(store.state.lastFocusedCityCode).toBe(101);
  });
});

describe("REQ-UI-006", () => {
  it("persists city selection across year, projection, and view changes", () => {
    const store = createUiShellStore({
      firstYear: 1960,
      lastYear: 2020,
      neighborLimit: 50,
    });
    store.selectCity(42);
    store.updateControls({ year: 1995, projectionEnd: "equirectangular" });
    store.updateControls({
      visibility: { ...store.state.controls.visibility, labels: false },
    });
    expect(store.state.selectedCityCode).toBe(42);
  });
});

describe("REQ-UI-007", () => {
  it("supports asynchronous debounced search and typed filters without stale results", async () => {
    vi.useFakeTimers();
    const handler = createQueryWorkerHandler();
    handler.handleMessage({
      type: "index",
      payload: {
        cityCodes: new Int32Array([10, 20]),
        cityNames: ["Paris", "Berlin"],
        countryCodes: ["FR", "DE"],
        edgeCount: 0,
        edgeSrcIndexes: new Uint32Array(0),
        edgeDstIndexes: new Uint32Array(0),
        edgeYearBegin: new Int32Array(0),
        edgeYearEnd: new Int32Array(0),
        enrichmentIndex: { tables: [] },
      },
    });
    const seen: number[][] = [];
    const controller = createQueryController({
      debounceMs: 250,
      transport: {
        postQuery: async (req) => handler.handleMessage(req),
      },
      onResults: (rows) => seen.push(rows.map((r) => r.cityCode)),
    });
    controller.search({ text: "pa", countryCode: "FR", year: 2000 });
    vi.advanceTimersByTime(250);
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([[10]]);
    controller.dispose();
    vi.useRealTimers();
  });
});

describe("REQ-UI-004 extended controls", () => {
  it("clamps year to [firstYear, lastYear], arcThickness, and lighting controls", () => {
    const store = createUiShellStore({
      firstYear: 1923,
      lastYear: 2011,
      neighborLimit: 36,
    });
    expect(store.state.limits.firstYear).toBe(1923);
    expect(store.state.controls.year).toBe(2011);
    expect(store.state.controls.coneShapeMode).toBe("road-only");
    expect(store.state.controls.corridorProfileMode).toBe("smooth");
    expect(store.state.controls.useSaddleTexture).toBe(true);
    expect(store.state.controls.saddleWidthKm).toBe(80);
    expect(store.state.controls.coneFacetCount).toBe(180);
    expect(store.state.controls.curvePointsPerCurve).toBe(24);
    expect(store.state.controls.arcThickness).toBe(1);
    expect(store.state.controls.cameraMode).toBe("orthographic");
    expect(store.state.controls.showTerrestrialArcs).toBe(true);
    expect(store.state.controls.autoFitScreen).toBe(true);

    store.updateControls({
      year: 0,
      coneShapeMode: "fastest-terrestrial",
      useSaddleTexture: false,
      saddleColor: "#2563eb",
      saddleWidthKm: 120,
      coneFacetCount: 500,
      curvePointsPerCurve: 100,
      cameraMode: "perspective",
      showTerrestrialArcs: false,
      arcThickness: 75,
      lightAmbient: -1,
      lightIntensity: 5,
      lightAzimuthDeg: -45,
      modeColors: { 2: "#16a34a" },
      modeCurveShapes: { 3: "ignore", 31: "broken" },
    });
    expect(store.state.controls.year).toBe(1923);
    expect(store.state.controls.coneShapeMode).toBe("fastest-terrestrial");
    expect(store.state.controls.useSaddleTexture).toBe(false);
    expect(store.state.controls.saddleColor).toBe("#2563eb");
    expect(store.state.controls.saddleWidthKm).toBe(120);
    expect(store.state.controls.coneFacetCount).toBe(360);
    expect(store.state.controls.curvePointsPerCurve).toBe(64);
    expect(store.state.controls.arcThickness).toBe(50);
    expect(store.state.controls.cameraMode).toBe("perspective");
    expect(store.state.controls.showTerrestrialArcs).toBe(false);
    expect(store.state.controls.lightAmbient).toBe(0);
    expect(store.state.controls.lightIntensity).toBe(1.5);
    expect(store.state.controls.lightAzimuthDeg).toBe(315);
    expect(store.state.controls.modeColors[2]).toBe("#16a34a");
    expect(store.state.controls.modeCurveShapes[3]).toBe("ignore");
    expect(store.state.controls.modeCurveShapes[31]).toBe("broken");
  });

  it("computes zoom-reactive time-space scale graduations in hours and minutes", () => {
    expect(formatTimeScaleDuration(0)).toBe("0");
    expect(formatTimeScaleDuration(30)).toBe("30 min");
    expect(formatTimeScaleDuration(90)).toBe("1h30");
    expect(formatTimeScaleDuration(120)).toBe("2 h");

    const zoomedOut = computeTimeScaleTicks(15_000, 460);
    const zoomedIn = computeTimeScaleTicks(1_500, 460);
    expect(zoomedOut.totalMinutes).toBeGreaterThan(zoomedIn.totalMinutes);
    expect(zoomedOut.ticks.length).toBe(5);
    expect(zoomedOut.ticks[0].label).toBe("0");

    const base = computeTimeScaleTicks(5_000, 400, 1);
    const extended = computeTimeScaleTicks(5_000, 400, 3);
    expect(extended.totalMinutes).toBeGreaterThan(base.totalMinutes);
    expect(extended.widthPx).toBeGreaterThan(base.widthPx);
  });

  it("advances temporal animation year within [firstYear, lastYear] and wraps at end", () => {
    expect(advanceAnimationYear(1900, 1900, 2020, 1)).toBe(1901);
    expect(advanceAnimationYear(2020, 1900, 2020, 1)).toBe(1900);
    expect(advanceAnimationYear(1950, 1900, 1950, 2)).toBe(1900);
    expect(advanceAnimationYear(1900, 1900, 1900, 1)).toBe(1900);
  });

  it("clamps coneOpacity between 0.2 and 1.0", () => {
    const store = createUiShellStore();
    expect(store.state.controls.coneOpacity).toBe(1);
    store.updateControls({ coneOpacity: 0.05 });
    expect(store.state.controls.coneOpacity).toBe(0.2);
    store.updateControls({ coneOpacity: 0.55 });
    expect(store.state.controls.coneOpacity).toBe(0.55);
    store.updateControls({ coneOpacity: 1.5 });
    expect(store.state.controls.coneOpacity).toBe(1);
  });

  it("supports fractional year interpolation and per-mode below/above arc elevation", () => {
    expect(advanceAnimationYearFloat(1950.5, 1950, 1960, 0.25)).toBeCloseTo(
      1950.75,
      6,
    );
    expect(advanceAnimationYearFloat(1960, 1950, 1960, 0.5)).toBe(1950);

    const store = createUiShellStore({ firstYear: 1950, lastYear: 2020 });
    store.updateControls({
      year: 2005.5,
      modeArcElevations: { 2: "above", 3: "below" },
    });
    expect(store.state.controls.year).toBeCloseTo(2005.5, 6);
    expect(store.state.controls.modeArcElevations[2]).toBe("above");
    expect(store.state.controls.modeArcElevations[3]).toBe("below");
    expect(store.state.controls.activeVariants["cone-intersections"]).toBe(
      "cone-intersections-o7",
    );
    store.updateControls({
      activeVariants: {
        ...store.state.controls.activeVariants,
        anamorphosis: "time-space-anamorphosis-azimuthal",
      },
    });
    expect(store.state.controls.activeVariants.anamorphosis).toBe(
      "time-space-anamorphosis-azimuthal",
    );
    expect(mdsManifest.variantGroup.label).toBe("Global MDS (GTS preserving)");
    expect(azimuthalManifest.variantGroup.label).toBe("City-Centered GTS");
    store.updateControls({
      activeVariants: {
        ...store.state.controls.activeVariants,
        "cone-flat-junction": "cone-flat-junction-dual-ring",
      },
    });
    expect(store.state.controls.activeVariants["cone-flat-junction"]).toBe(
      "cone-flat-junction-dual-ring",
    );
  });
});
