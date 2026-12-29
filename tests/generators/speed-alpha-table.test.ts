/**
 * @module tests/generators/speed-alpha-table.test
 * RED/GREEN tests for REQ-GEN-010 (`speed-alpha-table`):
 * yearly speed interpolation/extrapolation, terrestrial road clamping,
 * `Vmax` computation, `alpha = atan(sqrt((Vmax/V)^2 - 1))`, and `< 0` inactive sentinel.
 */

import { describe, expect, it } from "vitest";
import { computeSpeedAlphaTable } from "../../src/compute/generators/speed-alpha-table/generator.js";

describe("REQ-GEN-010: speed-alpha-table", () => {
  it("computes annualGlobals, modeSpeedMps, modeAlpha, and road clamp diagnostics", () => {
    // Mode 0: road (terrestrial = 1), 36 km/h (10 m/s) in 1950..1960
    // Mode 1: rail (terrestrial = 1), 18 km/h (5 m/s) in 1950 (clamped to road 10 m/s), 72 km/h (20 m/s) in 1960
    // Mode 2: air (terrestrial = 0), inactive in 1950, 144 km/h (40 m/s) in 1960
    const result = computeSpeedAlphaTable({
      firstYear: 1950,
      lastYear: 1960,
      roadModeDenseIndex: 0,
      modes: [
        { code: 1, terrestrial: true },
        { code: 2, terrestrial: true },
        { code: 3, terrestrial: false },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 1950, speedKph: 36 }] },
        {
          modeDenseIndex: 1,
          points: [
            { year: 1950, speedKph: 18 },
            { year: 1960, speedKph: 72 },
          ],
        },
        { modeDenseIndex: 2, points: [{ year: 1960, speedKph: 144 }] },
      ],
      activeYearsByMode: [
        { startYear: 1950, endYear: 1960 },
        { startYear: 1950, endYear: 1960 },
        { startYear: 1960, endYear: 1960 },
      ],
    });

    expect(result.yearCount).toBe(11);
    expect(result.modeCount).toBe(3);

    // Year 1950 (yearIndex 0): road=10 m/s, rail clamped from 5 -> 10 m/s, air inactive (< 0)
    expect(result.modeSpeedMps[0]).toBeCloseTo(10, 5);
    expect(result.modeSpeedMps[1]).toBeCloseTo(10, 5);
    expect(result.modeSpeedMps[2]).toBeLessThan(0);

    // Vmax(1950) = 10, Vroad = 10, roadAlpha = 0
    expect(result.annualGlobals[0]).toBeCloseTo(10, 5);
    expect(result.annualGlobals[1]).toBeCloseTo(10, 5);
    expect(result.annualGlobals[2]).toBeCloseTo(0, 5);

    expect(result.modeAlpha[0]).toBeCloseTo(0, 5);
    expect(result.modeAlpha[1]).toBeCloseTo(0, 5);
    expect(result.modeAlpha[2]).toBe(-1);

    // Road clamp diagnostic emitted for rail in 1950
    expect(
      result.roadClampDiagnostics.some(
        (d) => d.year === 1950 && d.modeCode === 2,
      ),
    ).toBe(true);

    // Year 1960 (yearIndex 10): road=10, rail=20, air=40 => Vmax=40
    const y10 = 10 * 3;
    expect(result.annualGlobals[10 * 4 + 0]).toBeCloseTo(40, 5);
    const expectedRoadAlpha = Math.atan(Math.sqrt((40 / 10) ** 2 - 1));
    expect(result.modeAlpha[y10 + 0]).toBeCloseTo(expectedRoadAlpha, 5);
    expect(result.modeAlpha[y10 + 2]).toBeCloseTo(0, 5);
  });

  it("excludes ignored modes from SMax and marks them inactive", () => {
    const result = computeSpeedAlphaTable({
      firstYear: 2010,
      lastYear: 2010,
      roadModeDenseIndex: 0,
      modes: [
        { code: 7, terrestrial: true },
        { code: 31, terrestrial: true },
        { code: 1, terrestrial: false },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 2010, speedKph: 80 }] },
        { modeDenseIndex: 1, points: [{ year: 2010, speedKph: 250 }] },
        { modeDenseIndex: 2, points: [{ year: 2010, speedKph: 460 }] },
      ],
      excludedModeDenseIndexes: [2],
    });

    // Air (idx 2) is ignored => SMax becomes HST (250 km/h = 69.444... m/s)
    expect(result.annualGlobals[0]).toBeCloseTo(250 / 3.6, 4);
    expect(result.modeAlpha[1]).toBeCloseTo(0, 3);
    expect(result.modeAlpha[2]).toBe(-1);
    expect(result.modeSpeedMps[2]).toBeLessThan(0);
  });
});
