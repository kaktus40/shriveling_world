/**
 * @module tests/data/speed-equation.test
 * RED/GREEN tests for REQ-DATA-007: historical yearly speed equation
 * (constant for single point, first-value hold, linear interpolation, linear extrapolation).
 */

import { describe, expect, it } from "vitest";
import {
  createSpeedInterpolator,
  kphToMps,
} from "../../src/core/data/preparation.js";

describe("REQ-DATA-007: yearly speed series equation", () => {
  it("interpolates linearly between points, holds before first, and extrapolates linearly after last", () => {
    const evalSpeed = createSpeedInterpolator([
      { year: 2002, speedKph: 150 },
      { year: 1998, speedKph: 100 },
    ]);

    // Before first year: constant hold
    expect(evalSpeed(1990)).toBe(100);
    // Exact points
    expect(evalSpeed(1998)).toBe(100);
    expect(evalSpeed(2002)).toBe(150);
    // Linear interpolation (1998: 100, 2002: 150 -> 2000: 125)
    expect(evalSpeed(2000)).toBeCloseTo(125, 6);
    // Linear extrapolation after last two points: slope = 50 / 4 = 12.5/yr -> 2006: 200
    expect(evalSpeed(2006)).toBeCloseTo(200, 6);
  });

  it("returns constant speed for a single speed sample and converts kph to m/s", () => {
    const single = createSpeedInterpolator([{ year: 1950, speedKph: 72 }]);
    expect(single(1900)).toBe(72);
    expect(single(1950)).toBe(72);
    expect(single(2020)).toBe(72);
    expect(kphToMps(72)).toBeCloseTo(20, 6);
  });

  it("uses binary search cleanly across multi-segment series", () => {
    const multi = createSpeedInterpolator([
      { year: 1900, speedKph: 20 },
      { year: 1950, speedKph: 60 },
      { year: 2000, speedKph: 100 },
      { year: 2020, speedKph: 140 },
    ]);
    expect(multi(1925)).toBeCloseTo(40, 6);
    expect(multi(2010)).toBeCloseTo(120, 6);
  });
});
