/**
 * L6 TDD tests for the historical yearly speed equation.
 * Covers linear interpolation, first-value hold before the first point,
 * two-point extrapolation after the last point, single-point constancy,
 * duplicate-year rejection, and empty-series error behavior.
 */
import { describe, expect, it } from "vitest";
import { DataError } from "../../src/core/data/errors";
import {
  createSpeedSeries,
  evaluateSpeedAtYear,
} from "../../src/core/data/speed-equation";

describe("REQ-DATA-007 yearly speed equation", () => {
  it("T-REQ-DATA-007-U01 interpolates linearly between known years", () => {
    const series = createSpeedSeries([
      { year: 1920, speedMps: 10 },
      { year: 1930, speedMps: 20 },
    ]);
    expect(evaluateSpeedAtYear(series, 1920)).toBeCloseTo(10, 12);
    expect(evaluateSpeedAtYear(series, 1925)).toBeCloseTo(15, 12);
    expect(evaluateSpeedAtYear(series, 1930)).toBeCloseTo(20, 12);
  });

  it("T-REQ-DATA-007-U02 holds the first value before the first point and extrapolates after the last two", () => {
    const series = createSpeedSeries([
      { year: 1920, speedMps: 10 },
      { year: 1930, speedMps: 20 },
    ]);
    expect(evaluateSpeedAtYear(series, 1900)).toBeCloseTo(10, 12);
    expect(evaluateSpeedAtYear(series, 1940)).toBeCloseTo(30, 12);
    expect(evaluateSpeedAtYear(series, 1950)).toBeCloseTo(40, 12);
  });

  it("T-REQ-DATA-007-U03 keeps a single known value constant for every year", () => {
    const series = createSpeedSeries([{ year: 1950, speedMps: 55.5 }]);
    expect(evaluateSpeedAtYear(series, 1900)).toBeCloseTo(55.5, 12);
    expect(evaluateSpeedAtYear(series, 1950)).toBeCloseTo(55.5, 12);
    expect(evaluateSpeedAtYear(series, 2030)).toBeCloseTo(55.5, 12);
  });

  it("T-REQ-DATA-007-U04 sorts unsorted points and rejects duplicate years", () => {
    const series = createSpeedSeries([
      { year: 1930, speedMps: 20 },
      { year: 1920, speedMps: 10 },
    ]);
    expect(Array.from(series.years)).toEqual([1920, 1930]);
    expect(evaluateSpeedAtYear(series, 1925)).toBeCloseTo(15, 12);

    try {
      createSpeedSeries([
        { year: 1920, speedMps: 10 },
        { year: 1920, speedMps: 12 },
      ]);
      throw new Error("Expected duplicate year error");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      expect((error as DataError).code).toBe("DATASET_INVALID");
      expect((error as DataError).message).toMatch(/duplicate speed year/i);
    }
  });

  it("T-REQ-DATA-007-U05 rejects evaluation of an empty speed series", () => {
    const series = createSpeedSeries([]);
    expect(() => evaluateSpeedAtYear(series, 2000)).toThrow(DataError);
    expect(() => evaluateSpeedAtYear(series, 2000)).toThrow(/no speed points/i);
  });
});
