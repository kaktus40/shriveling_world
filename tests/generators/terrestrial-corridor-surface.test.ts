/**
 * @module tests/generators/terrestrial-corridor-surface.test
 * Unit tests for `REQ-GEN-027` (`terrestrial-corridor-surface`):
 * builds volumetric corridor meshes connecting active terrestrial broken arches
 * down to the underlying `road-only` cones across all 4 cross-section profiles.
 */

import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { computeTerrestrialArcs } from "../../src/compute/generators/terrestrial-arcs/generator.js";
import {
  type CorridorProfileMode,
  computeConeSaddleOcclusionMask,
  computeTerrestrialCorridorSurface,
} from "../../src/compute/generators/terrestrial-corridor-surface/generator.js";

describe("REQ-GEN-027: terrestrial-corridor-surface", () => {
  it("builds finite volumetric corridor meshes for all 4 cross-section profiles", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.08, 0]),
    );
    const arcs = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([2000]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 5,
      modeAlpha: new Float32Array([1.3, 0.5]),
      modeCount: 2,
      yearIndex: 0,
    });

    const profiles: CorridorProfileMode[] = [
      "ogive",
      "smooth",
      "angular",
      "far-cone",
    ];
    for (const profile of profiles) {
      const res = computeTerrestrialCorridorSurface({
        activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
        pointsPerCurve: arcs.pointsPerCurve,
        terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
        terrestrialArcModeDenseIndexes: arcs.terrestrialArcModeDenseIndexes,
        cityNedToEcef,
        roadAlpha: 1.3,
        profileMode: profile,
        earthRadiusMeters: EARTH_RADIUS_METERS,
      });

      expect(res.vertexCount).toBeGreaterThan(0);
      expect(res.positionsEcef.length).toBe(res.vertexCount * 3);
      expect(res.indexBuffer.length).toBeGreaterThan(0);
      expect(res.modeIndexByVertex.length).toBe(res.vertexCount);
      for (let i = 0; i < res.positionsEcef.length; i += 1) {
        expect(Number.isFinite(res.positionsEcef[i])).toBe(true);
      }
      for (let i = 0; i < res.indexBuffer.length; i += 1) {
        expect(res.indexBuffer[i]).toBeLessThan(res.vertexCount);
      }
      expect(res.modeIndexByVertex[0]).toBe(1);

      // Outer skirt vertices at city node s=0 must tuck below EARTH_RADIUS_METERS (no gap above cone)
      const cols = 6 * 2 + 1;
      const rEdge = Math.hypot(
        res.positionsEcef[0],
        res.positionsEcef[1],
        res.positionsEcef[2],
      );
      const rRightEdge = Math.hypot(
        res.positionsEcef[(cols - 1) * 3 + 0],
        res.positionsEcef[(cols - 1) * 3 + 1],
        res.positionsEcef[(cols - 1) * 3 + 2],
      );
      expect(rEdge).toBeLessThan(EARTH_RADIUS_METERS);
      expect(rRightEdge).toBeLessThan(EARTH_RADIUS_METERS);

      // Angular node transition: at s=0, intermediate lateral steps match linear cone slope
      const midCol = 3; // half-way between center (6) and left edge (0)
      const rQuarter = Math.hypot(
        res.positionsEcef[midCol * 3 + 0],
        res.positionsEcef[midCol * 3 + 1],
        res.positionsEcef[midCol * 3 + 2],
      );
      expect(rQuarter).toBeGreaterThanOrEqual(rEdge - 1);
    }
  });

  it("masks cone vertices occluded under active saddle corridors", () => {
    const R = EARTH_RADIUS_METERS;
    const arcs = computeTerrestrialArcs({
      cityNedToEcef: buildStaticCityMatrices(
        new Float32Array([0, 0, (1 * Math.PI) / 180, 0]),
      ),
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([1900]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 9,
      modeAlpha: new Float32Array([1.2, 0.4]),
      modeCount: 2,
      yearIndex: 0,
    });
    const lon0 = (0.5 * Math.PI) / 180;
    const lon1 = (20 * Math.PI) / 180;
    const lat1 = (20 * Math.PI) / 180;
    const conePos = new Float32Array([
      Math.cos(lon0) * (R - 50_000),
      Math.sin(lon0) * (R - 50_000),
      0,
      Math.cos(lat1) * Math.cos(lon1) * (R - 50_000),
      Math.cos(lat1) * Math.sin(lon1) * (R - 50_000),
      Math.sin(lat1) * (R - 50_000),
    ]);
    const mask = computeConeSaddleOcclusionMask({
      conePositionsEcef: conePos,
      activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
      pointsPerCurve: arcs.pointsPerCurve,
      terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
      lateralWidthMeters: 80_000,
    });
    expect(mask.length).toBe(2);
    expect(mask[0]).toBe(1);
    expect(mask[1]).toBe(0);
  });
});
