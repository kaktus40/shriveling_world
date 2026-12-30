/**
 * @module tests/generators/terrestrial-arcs.test
 * Unit tests for `REQ-GEN-025` (`terrestrial-arcs`):
 * filters active terrestrial edges faster than Road, deduplicates undirected links,
 * and evaluates great-circle centerlines in ECEF.
 */

import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { computeTerrestrialArcs } from "../../src/compute/generators/terrestrial-arcs/generator.js";

describe("REQ-GEN-025: terrestrial-arcs", () => {
  it("filters out Road, aerial, and inactive edges and deduplicates bidirectional terrestrial arcs", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.1, 0]),
    );
    // Modes: 0=Road(terr=1), 1=Train(terr=1), 2=Air(terr=0)
    const result = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0, 1, 0, 0, 0]),
      edgeDestIndexes: new Uint32Array([1, 0, 1, 1, 1]),
      edgeModeDenseIndexes: new Uint8Array([1, 1, 0, 2, 1]),
      edgeYearBegins: new Int32Array([2000, 2000, 2000, 2000, 2020]),
      edgeYearEnds: new Int32Array([2015, 2015, 2015, 2015, 2030]),
      modeTerrestrialFlags: new Uint8Array([1, 1, 0]),
      roadDenseIndex: 0,
      year: 2011,
      pointsPerCurve: 3,
    });

    // Only 1 deduplicated Train arc active in 2011 (edges 0 & 1 collapse to 1; Road, Air, and 2020+ skipped)
    expect(result.activeTerrestrialArcCount).toBe(1);
    expect(result.terrestrialArcModeDenseIndexes[0]).toBe(1);
    expect(result.terrestrialArcCenterlineEcef.length).toBe(3 * 4);

    // Midpoint lies on radius = R + 4000 m when modeAlpha is omitted
    const mx = result.terrestrialArcCenterlineEcef[4];
    const my = result.terrestrialArcCenterlineEcef[5];
    const mz = result.terrestrialArcCenterlineEcef[6];
    expect(Math.hypot(mx, my, mz)).toBeCloseTo(EARTH_RADIUS_METERS + 4_000, -2);
  });

  it("depresses midpoint into a V-shaped broken arch when modeAlpha is provided", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.1, 0]),
    );
    const alpha = Math.PI / 4; // tan(pi/4) = 1
    const result = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([2000]),
      edgeYearEnds: new Int32Array([2015]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 3,
      modeAlpha: new Float32Array([1.2, alpha]),
      modeCount: 2,
      yearIndex: 0,
    });

    const mx = result.terrestrialArcCenterlineEcef[4];
    const my = result.terrestrialArcCenterlineEcef[5];
    const mz = result.terrestrialArcCenterlineEcef[6];
    const midR = Math.hypot(mx, my, mz);
    const expectedMidR =
      EARTH_RADIUS_METERS - 0.5 * EARTH_RADIUS_METERS * 0.1 * Math.tan(alpha);
    expect(midR).toBeCloseTo(expectedMidR, -2);
  });

  it("elevates midpoint above the city plane when modeArcAbove is set for a terrestrial mode", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.1, 0]),
    );
    const alpha = Math.PI / 4;
    const result = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([2000]),
      edgeYearEnds: new Int32Array([2015]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 3,
      modeAlpha: new Float32Array([1.2, alpha]),
      modeCount: 2,
      yearIndex: 0,
      modeArcAbove: new Uint8Array([0, 1]),
    });
    const mx = result.terrestrialArcCenterlineEcef[4];
    const my = result.terrestrialArcCenterlineEcef[5];
    const mz = result.terrestrialArcCenterlineEcef[6];
    const midR = Math.hypot(mx, my, mz);
    const expectedMidR =
      EARTH_RADIUS_METERS + 0.5 * EARTH_RADIUS_METERS * 0.1 * Math.tan(alpha);
    expect(midR).toBeCloseTo(expectedMidR, -2);
  });
});
