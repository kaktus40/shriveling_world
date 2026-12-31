import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { computeTimeSpaceAnamorphosis } from "../../src/compute/generators/time-space-anamorphosis/generator.js";
import { createUiShellStore } from "../../src/ui/shell-state.js";

describe("REQ-GEN-028: time-space-anamorphosis (ETG-preserving MDS + Shrivel)", () => {
  it("returns exact input matrices with zero displacement when anamorphosisPercent is 0", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0, 0, 0.02]),
    );
    const res = computeTimeSpaceAnamorphosis({
      cityCount: 3,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1]),
      edgeDestIndexes: new Uint32Array([1, 2]),
      edgeModeDenseIndexes: new Uint8Array([1, 0]),
      edgeYearBegins: new Int32Array([1900, 1900]),
      edgeYearEnds: new Int32Array([2020, 2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      modeAlpha: new Float32Array([1.2, 0.0]),
      modeSpeedMps: new Float32Array([25, 100]),
      vMaxMps: 100,
      roadAlpha: 1.2,
      modeCount: 2,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 0,
    });
    expect(res.maxDisplacementMeters).toBe(0);
    expect(res.movedCityCount).toBe(0);
    expect(Array.from(res.deformedCityNedToEcef)).toEqual(
      Array.from(cityNedToEcef),
    );
  });

  it("pins SMax-connected cities, displaces slow-only cities via MDS, and lowers directional alpha to preserve ETG", () => {
    // City 0 & City 1 connected by fastest mode (mode 1, V = Vmax = 100 m/s, alpha = 0)
    // City 2 connected to City 1 only by Road (mode 0, V = 25 m/s, alpha = atan(sqrt(15)) ~= 1.318 rad)
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0, 0.02, 0.02]),
    );
    const roadAlpha = Math.atan(Math.sqrt(15));
    const res = computeTimeSpaceAnamorphosis({
      cityCount: 3,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1, 1, 2]),
      edgeDestIndexes: new Uint32Array([1, 0, 2, 1]),
      edgeModeDenseIndexes: new Uint8Array([1, 1, 0, 0]),
      edgeYearBegins: new Int32Array([1900, 1900, 1900, 1900]),
      edgeYearEnds: new Int32Array([2020, 2020, 2020, 2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      modeAlpha: new Float32Array([roadAlpha, 0]),
      modeSpeedMps: new Float32Array([25, 100]),
      vMaxMps: 100,
      roadAlpha,
      modeCount: 2,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 100,
    });

    // Cities 0 & 1 are on SMax -> pinned (0 displacement)
    expect(res.pinnedMask[0]).toBe(1);
    expect(res.pinnedMask[1]).toBe(1);
    expect(res.pinnedMask[2]).toBe(0);
    expect(res.cityDisplacementMeters[0]).toBe(0);
    expect(res.cityDisplacementMeters[1]).toBe(0);

    // City 2 is unpinned -> displaced outward toward ETG travel distance
    expect(res.cityDisplacementMeters[2]).toBeGreaterThan(1_000);
    expect(res.movedCityCount).toBe(1);

    // Summit stays on sphere of radius EARTH_RADIUS_METERS
    const sx = res.deformedCityNedToEcef[2 * 16 + 12];
    const sy = res.deformedCityNedToEcef[2 * 16 + 13];
    const sz = res.deformedCityNedToEcef[2 * 16 + 14];
    expect(Math.hypot(sx, sy, sz)).toBeCloseTo(EARTH_RADIUS_METERS, 0);

    // Directional alpha for City 2 toward City 1 is lower than roadAlpha (flatter cone!)
    const alpha2 = res.cityEffectiveAlphaByAzimuth?.(2, 0);
    expect(alpha2).toBeDefined();
    expect(alpha2 ?? roadAlpha).toBeLessThan(roadAlpha);
  });

  it("does not deploy MDS when all cities are connected to SMax", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0]),
    );
    const res = computeTimeSpaceAnamorphosis({
      cityCount: 2,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1]),
      edgeDestIndexes: new Uint32Array([1, 0]),
      edgeModeDenseIndexes: new Uint8Array([1, 1]),
      edgeYearBegins: new Int32Array([1900, 1900]),
      edgeYearEnds: new Int32Array([2020, 2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      modeAlpha: new Float32Array([1.2, 0]),
      modeSpeedMps: new Float32Array([25, 100]),
      vMaxMps: 100,
      roadAlpha: 1.2,
      modeCount: 2,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 100,
    });
    expect(res.movedCityCount).toBe(0);
    expect(res.maxDisplacementMeters).toBe(0);
  });

  it("clamps anamorphosisPercent in [0, 100] in shell-state", () => {
    const store = createUiShellStore();
    expect(store.state.controls.anamorphosisPercent).toBe(0);
    store.updateControls({ anamorphosisPercent: -10 });
    expect(store.state.controls.anamorphosisPercent).toBe(0);
    store.updateControls({ anamorphosisPercent: 150 });
    expect(store.state.controls.anamorphosisPercent).toBe(100);
  });

  it("ignores modes with modeAlpha < 0 (ignore) when determining pinned SMax cities", () => {
    // Mode 2 (Air, 200 m/s) has modeAlpha = -1 (ignored), Mode 1 (HST, 100 m/s) is new SMax
    // Cities 0 & 1 connected by HST (pinned), Cities 2 & 3 connected by Air(ignored)+Road (unpinned!)
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.02, 0, 0, 0.02, 0.02, 0.02]),
    );
    const roadAlpha = Math.atan(Math.sqrt(15));
    const res = computeTimeSpaceAnamorphosis({
      cityCount: 4,
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1, 2, 3, 1, 2]),
      edgeDestIndexes: new Uint32Array([1, 0, 3, 2, 2, 1]),
      edgeModeDenseIndexes: new Uint8Array([1, 1, 2, 2, 0, 0]),
      edgeYearBegins: new Int32Array([1990, 1990, 1990, 1990, 1990, 1990]),
      edgeYearEnds: new Int32Array([2020, 2020, 2020, 2020, 2020, 2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1, 0]),
      modeAlpha: new Float32Array([roadAlpha, 0, -1]),
      modeSpeedMps: new Float32Array([25, 100, 200]),
      vMaxMps: 100,
      roadAlpha,
      modeCount: 3,
      year: 1996,
      yearIndex: 0,
      anamorphosisPercent: 100,
    });
    expect(res.pinnedMask[0]).toBe(1);
    expect(res.pinnedMask[1]).toBe(1);
    expect(res.pinnedMask[2]).toBe(0);
    expect(res.pinnedMask[3]).toBe(0);
  });

  it("moves unpinned road-only cities via implicit knnBase road links when Aircraft is ignored", () => {
    const roadAlpha = 1.2;
    const deg = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 1 * deg, 0, 0.5 * deg, 0.5 * deg]),
    );
    // Only edge (0,1) is HST (vMax = 100 m/s); city 2 is road-only with zero explicit edges
    const res = computeTimeSpaceAnamorphosis({
      cityCount: 3,
      cityNedToEcef: matrices,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([1990]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      modeAlpha: new Float32Array([roadAlpha, 0.2]),
      modeSpeedMps: new Float32Array([20, 100]),
      vMaxMps: 100,
      roadAlpha,
      roadSpeedMps: 20,
      knnSelectedBySector: new Int32Array([1, 2, 0, 2, 0, 1]),
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      modeCount: 2,
      year: 2010,
      yearIndex: 0,
      anamorphosisPercent: 100,
    });
    expect(res.pinnedMask[0]).toBe(1);
    expect(res.pinnedMask[1]).toBe(1);
    expect(res.pinnedMask[2]).toBe(0);
    expect(res.movedCityCount).toBe(1);
    expect(res.cityDisplacementMeters[2]).toBeGreaterThan(1_000);
  });
});
