/**
 * L10 TDD tests for speed-alpha-table (REQ-GEN-010).
 * Verifies yearly speeds/alphas, interpolation/extrapolation reuse, road clamp
 * rules, inactive sentinels, diagnostics counts, validation, and a real
 * prepared 19-dataset run.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  computeSpeedAlphaTable,
  INACTIVE_ALPHA,
  yearSpanFromPrepared,
} from "../../src/compute/generators/speed-alpha-table";
import { parseCsvFiles } from "../../src/core/data/csv-parse";
import { classifyDatasetFiles } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import type {
  PreparedData,
  PreparedModes,
} from "../../src/core/data/prepared-data";
import { prepareDataset } from "../../src/core/data/prepared-data";
import { createSpeedSeries } from "../../src/core/data/speed-equation";

function makeModes(
  entries: readonly [name: string, code: number, terrestrial: number][],
): PreparedModes {
  const sorted = [...entries].sort((left, right) => left[1] - right[1]);
  const code = new Int32Array(sorted.length);
  const names: string[] = [];
  const terrestrial = new Uint8Array(sorted.length);
  const indexByCode = new Map<number, number>();
  sorted.forEach(([name, modeCode, flag], index) => {
    code[index] = modeCode;
    names.push(name);
    terrestrial[index] = flag;
    indexByCode.set(modeCode, index);
  });
  return { count: sorted.length, code, names, terrestrial, indexByCode };
}

function series(points: readonly [number, number][]) {
  return createSpeedSeries(
    points.map(([year, speedMps]) => ({ year, speedMps })),
  );
}

describe("REQ-GEN-010 speed-alpha-table", () => {
  it("T-REQ-GEN-010-U01 computes yearly speeds, Vmax, and alphas in year-major order", () => {
    const modeTable = makeModes([
      ["Road", 7, 1],
      ["Rail", 31, 1],
      ["Plane", 3, 0],
    ]);
    const result = computeSpeedAlphaTable({
      modeTable,
      speedSeries: [
        series([[1920, 100]]),
        series([[1920, 10]]),
        series([[1920, 30]]),
      ],
      yearSpan: { begin: 1920, end: 1922 },
    });
    const globals = result.annualGlobals;
    expect(globals.beginYear).toBe(1920);
    expect(globals.endYear).toBe(1922);
    expect(globals.yearCount).toBe(3);
    expect(globals.modeCount).toBe(3);
    expect(globals.roadModeIndex).toBe(1);
    expect(result.modeSpeedMps.length).toBe(9);
    expect(result.modeAlpha.length).toBe(9);
    // Dense mode indexes are sorted by code: Plane=0, Road=1, Rail=2.
    for (let yearIndex = 0; yearIndex < 3; yearIndex += 1) {
      const base = yearIndex * 3;
      expect(result.modeSpeedMps[base]).toBeCloseTo(100, 12);
      expect(result.modeSpeedMps[base + 1]).toBeCloseTo(10, 12);
      expect(result.modeSpeedMps[base + 2]).toBeCloseTo(30, 12);
      expect(result.modeAlpha[base]).toBeCloseTo(0, 12);
      expect(result.modeAlpha[base + 1]).toBeCloseTo(
        Math.atan(Math.sqrt((100 / 10) ** 2 - 1)),
        12,
      );
      expect(result.modeAlpha[base + 2]).toBeCloseTo(
        Math.atan(Math.sqrt((100 / 30) ** 2 - 1)),
        12,
      );
      expect(globals.vmaxMps[yearIndex]).toBeCloseTo(100, 12);
      expect(globals.roadAlpha[yearIndex]).toBeCloseTo(
        Math.atan(Math.sqrt(99)),
        12,
      );
      expect(globals.terrestrialMinAlpha[yearIndex]).toBeCloseTo(
        Math.atan(Math.sqrt((100 / 30) ** 2 - 1)),
        12,
      );
      expect(globals.clampedCounts[yearIndex]).toBe(0);
    }
  });

  it("T-REQ-GEN-010-U02 applies speed equation, road clamp, and inactive sentinels", () => {
    const modeTable = makeModes([
      ["Road", 7, 1],
      ["SlowCoach", 9, 1],
      ["FastRail", 31, 1],
      ["Plane", 3, 0],
    ]);
    const result = computeSpeedAlphaTable({
      modeTable,
      speedSeries: [
        series([]),
        series([
          [1920, 10],
          [1922, 14],
        ]),
        series([[1920, 4]]),
        series([[1920, 30]]),
      ],
      yearSpan: { begin: 1919, end: 1923 },
    });
    const globals = result.annualGlobals;
    expect(globals.yearCount).toBe(5);
    expect(globals.modeCount).toBe(4);
    expect(globals.roadModeIndex).toBe(1);
    // Dense order by code: 0 Plane (inactive), 1 Road, 2 SlowCoach, 3 FastRail.
    const row = (yearIndex: number) => yearIndex * 4;
    // 1919 holds first speed 10.
    expect(result.modeSpeedMps[row(0) + 1]).toBeCloseTo(10, 12);
    // 1921 interpolates Road to 12.
    expect(result.modeSpeedMps[row(2) + 1]).toBeCloseTo(12, 12);
    // 1923 extrapolates Road using last two points: 16.
    expect(result.modeSpeedMps[row(4) + 1]).toBeCloseTo(16, 12);
    // SlowCoach is clamped to Road speed each year (4 -> 10/12/14/16).
    for (let yearIndex = 0; yearIndex < 5; yearIndex += 1) {
      expect(result.modeSpeedMps[row(yearIndex) + 2]).toBeCloseTo(
        result.modeSpeedMps[row(yearIndex) + 1] as number,
        12,
      );
      expect(globals.clampedCounts[yearIndex]).toBe(1);
      expect(result.modeAlpha[row(yearIndex)]).toBe(INACTIVE_ALPHA);
      expect(globals.vmaxMps[yearIndex]).toBeCloseTo(30, 12);
      expect(result.modeAlpha[row(yearIndex) + 3]).toBeCloseTo(0, 12);
    }
    // Missing Road mode uses first; fallback road alpha is pi/2.
    const noRoad = computeSpeedAlphaTable({
      modeTable: makeModes([
        ["Plane", 3, 0],
        ["Rail", 31, 1],
      ]),
      speedSeries: [series([[2000, 100]]), series([])],
      yearSpan: { begin: 2000, end: 2000 },
    });
    expect(noRoad.annualGlobals.roadModeIndex).toBe(-1);
    expect(noRoad.annualGlobals.roadAlpha[0]).toBeCloseTo(Math.PI / 2, 12);
    expect(noRoad.modeAlpha[0]).toBeCloseTo(0, 12);
    expect(noRoad.modeAlpha[1]).toBe(INACTIVE_ALPHA);

    // No active mode at all: all sentinels and zero Vmax.
    const empty = computeSpeedAlphaTable({
      modeTable: makeModes([["Road", 7, 1]]),
      speedSeries: [series([])],
      yearSpan: { begin: 2000, end: 2000 },
    });
    expect(empty.annualGlobals.vmaxMps[0]).toBe(0);
    expect(empty.modeAlpha[0]).toBe(INACTIVE_ALPHA);
    expect(empty.modeSpeedMps[0]).toBe(0);
    expect(empty.annualGlobals.roadAlpha[0]).toBeCloseTo(Math.PI / 2, 12);
  });

  it("T-REQ-GEN-010-U03 validates inputs and runs deterministically on the real 19 dataset", () => {
    const modes = makeModes([["Road", 7, 1]]);
    const validSeries = [series([[2000, 10]])];
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: { ...modes, names: [] },
        speedSeries: validSeries,
        yearSpan: { begin: 2000, end: 2000 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: [],
        yearSpan: { begin: 2000, end: 2000 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: [
          {
            years: new Int32Array([2001, 2000]),
            speedMps: new Float64Array([10]),
          },
        ],
        yearSpan: { begin: 2000, end: 2001 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: validSeries,
        yearSpan: { begin: 2001, end: 2000 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: validSeries,
        yearSpan: { begin: 2000.5, end: 2001 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: [
          {
            years: new Int32Array([2001, 2000]),
            speedMps: new Float64Array([10, 10]),
          },
        ],
        yearSpan: { begin: 2000, end: 2001 },
      }),
    ).toThrow(DataError);
    expect(() =>
      computeSpeedAlphaTable({
        modeTable: modes,
        speedSeries: [
          {
            years: new Int32Array([2000]),
            speedMps: new Float64Array([0]),
          },
        ],
        yearSpan: { begin: 2000, end: 2000 },
      }),
    ).toThrow(DataError);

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
    const prepared: PreparedData = prepareDataset(
      classifyDatasetFiles(files),
      parseCsvFiles(files).tables,
    );
    const span = yearSpanFromPrepared(prepared);
    expect(span.begin).toBeLessThanOrEqual(span.end);
    expect(span.end).toBe(prepared.lastYear);
    const result = computeSpeedAlphaTable({
      modeTable: prepared.modes,
      speedSeries: prepared.speeds.pointsByMode,
      yearSpan: span,
    });
    expect(result.annualGlobals.modeCount).toBe(prepared.modes.count);
    expect(result.modeSpeedMps.length).toBe(
      result.annualGlobals.yearCount * prepared.modes.count,
    );
    expect(result.annualGlobals.roadModeIndex).toBeGreaterThanOrEqual(0);
    for (
      let yearIndex = 0;
      yearIndex < result.annualGlobals.yearCount;
      yearIndex += 1
    ) {
      expect(Number.isFinite(result.annualGlobals.vmaxMps[yearIndex])).toBe(
        true,
      );
      expect(Number.isFinite(result.annualGlobals.roadAlpha[yearIndex])).toBe(
        true,
      );
      for (let mode = 0; mode < prepared.modes.count; mode += 1) {
        const index = yearIndex * prepared.modes.count + mode;
        const alpha = result.modeAlpha[index] as number;
        expect(Number.isFinite(alpha)).toBe(true);
        expect(alpha === INACTIVE_ALPHA || alpha >= 0).toBe(true);
      }
    }
    const again = computeSpeedAlphaTable({
      modeTable: prepared.modes,
      speedSeries: prepared.speeds.pointsByMode,
      yearSpan: span,
    });
    expect(Array.from(again.modeSpeedMps)).toEqual(
      Array.from(result.modeSpeedMps),
    );
    expect(Array.from(again.modeAlpha)).toEqual(Array.from(result.modeAlpha));
  });
});
