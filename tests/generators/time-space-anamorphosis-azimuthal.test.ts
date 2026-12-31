import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { computeAzimuthalTimeSpaceAnamorphosis } from "../../src/compute/generators/time-space-anamorphosis-azimuthal/generator.js";

describe("REQ-GEN-029: time-space-anamorphosis-azimuthal (city-centered variant)", () => {
  it("returns exact input matrices when anamorphosisPercent is 0", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0]),
    );
    const res = computeAzimuthalTimeSpaceAnamorphosis({
      cityCount: 2,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([0]),
      edgeYearBegins: new Int32Array([1900]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1]),
      modeAlpha: new Float32Array([1.2]),
      modeSpeedMps: new Float32Array([25]),
      vMaxMps: 100,
      roadAlpha: 1.2,
      modeCount: 1,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 0,
      centerCityIndex: 0,
    });
    expect(res.movedCityCount).toBe(0);
    expect(res.maxDisplacementMeters).toBe(0);
  });

  it("keeps the center pole city fixed and stretches unpinned connected cities radially toward ETG duration", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0]),
    );
    const roadAlpha = Math.atan(Math.sqrt(15)); // Vmax/V = 4
    const res = computeAzimuthalTimeSpaceAnamorphosis({
      cityCount: 2,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1]),
      edgeDestIndexes: new Uint32Array([1, 0]),
      edgeModeDenseIndexes: new Uint8Array([0, 0]),
      edgeYearBegins: new Int32Array([1900, 1900]),
      edgeYearEnds: new Int32Array([2020, 2020]),
      modeTerrestrialFlags: new Uint8Array([1]),
      modeAlpha: new Float32Array([roadAlpha]),
      modeSpeedMps: new Float32Array([25]),
      vMaxMps: 100,
      roadAlpha,
      modeCount: 1,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 100,
      centerCityIndex: 0,
    });
    expect(res.pinnedMask[0]).toBe(1);
    expect(res.cityDisplacementMeters[0]).toBe(0);
    expect(res.cityDisplacementMeters[1]).toBeGreaterThan(10_000);
    const sx = res.deformedCityNedToEcef[1 * 16 + 12];
    const sy = res.deformedCityNedToEcef[1 * 16 + 13];
    const sz = res.deformedCityNedToEcef[1 * 16 + 14];
    expect(Math.hypot(sx, sy, sz)).toBeCloseTo(EARTH_RADIUS_METERS, 0);
    expect(
      res.cityEffectiveAlphaByAzimuth?.(1, Math.PI * 1.5) ?? roadAlpha,
    ).toBeLessThan(roadAlpha);
  });
});
