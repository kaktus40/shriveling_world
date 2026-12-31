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

      // Outer skirt vertices at s=1 must tuck below EARTH_RADIUS_METERS (no gap above cone)
      const cols = 6 * 2 + 1;
      const s1Base = cols * 3;
      const rEdge = Math.hypot(
        res.positionsEcef[s1Base + 0],
        res.positionsEcef[s1Base + 1],
        res.positionsEcef[s1Base + 2],
      );
      const rRightEdge = Math.hypot(
        res.positionsEcef[s1Base + (cols - 1) * 3 + 0],
        res.positionsEcef[s1Base + (cols - 1) * 3 + 1],
        res.positionsEcef[s1Base + (cols - 1) * 3 + 2],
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

  it("aligns the first two and last two saddle segments strictly on the cone walls", () => {
    const R = EARTH_RADIUS_METERS;
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, (2 * Math.PI) / 180, 0]),
    );
    const roadAlpha = 0.9;
    const arcs = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([1900]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 9,
      modeAlpha: new Float32Array([roadAlpha, 0.25]),
      modeCount: 2,
      yearIndex: 0,
    });

    const ogive = computeTerrestrialCorridorSurface({
      activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
      pointsPerCurve: 9,
      terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
      terrestrialArcModeDenseIndexes: arcs.terrestrialArcModeDenseIndexes,
      cityNedToEcef,
      cityCount: 2,
      roadAlpha,
      profileMode: "ogive",
      crossSectionSteps: 4,
    });
    const angular = computeTerrestrialCorridorSurface({
      activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
      pointsPerCurve: 9,
      terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
      terrestrialArcModeDenseIndexes: arcs.terrestrialArcModeDenseIndexes,
      cityNedToEcef,
      cityCount: 2,
      roadAlpha,
      profileMode: "angular",
      crossSectionSteps: 4,
    });

    const cols = 4 * 2 + 1;
    // At s=0, s=1, s=2 (first 2 segments) and s=6, s=7, s=8 (last 2 segments),
    // ogive must match angular (cone-wall aligned) exactly, while at s=4 (mid-span) they differ
    for (const s of [0, 1, 2, 6, 7, 8]) {
      const idx = (s * cols + 2) * 3;
      const rOgive = Math.hypot(
        ogive.positionsEcef[idx],
        ogive.positionsEcef[idx + 1],
        ogive.positionsEcef[idx + 2],
      );
      const rAng = Math.hypot(
        angular.positionsEcef[idx],
        angular.positionsEcef[idx + 1],
        angular.positionsEcef[idx + 2],
      );
      expect(rOgive).toBeCloseTo(rAng, 1);
      expect(rOgive).toBeLessThanOrEqual(R + 1);
    }
    const midIdx = (4 * cols + 2) * 3;
    const rMidOgive = Math.hypot(
      ogive.positionsEcef[midIdx],
      ogive.positionsEcef[midIdx + 1],
      ogive.positionsEcef[midIdx + 2],
    );
    const rMidAng = Math.hypot(
      angular.positionsEcef[midIdx],
      angular.positionsEcef[midIdx + 1],
      angular.positionsEcef[midIdx + 2],
    );
    expect(rMidOgive).toBeGreaterThan(rMidAng + 100);
  });

  it("flares saddle width linearly from 0 at city apexes to max width at midpoint (folded-paper shape)", () => {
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
      pointsPerCurve: 9,
      modeAlpha: new Float32Array([1.3, 0.4]),
      modeCount: 2,
      yearIndex: 0,
    });

    const angular = computeTerrestrialCorridorSurface({
      activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
      pointsPerCurve: arcs.pointsPerCurve,
      terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
      terrestrialArcModeDenseIndexes: arcs.terrestrialArcModeDenseIndexes,
      cityNedToEcef,
      roadAlpha: 1.3,
      profileMode: "angular",
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    const cols = 9;
    // At s = 0 (city A), left edge (col 0) and right edge (col 8) collapse to 0 lateral width
    const left0 = 0;
    const right0 = (cols - 1) * 3;
    const widthAtStart = Math.hypot(
      angular.positionsEcef[right0] - angular.positionsEcef[left0],
      angular.positionsEcef[right0 + 1] - angular.positionsEcef[left0 + 1],
      angular.positionsEcef[right0 + 2] - angular.positionsEcef[left0 + 2],
    );
    expect(widthAtStart).toBeCloseTo(0, 1);

    // At s = 4 (midpoint), width is widest (> 20 km)
    const leftMid = 4 * cols * 3;
    const rightMid = (4 * cols + (cols - 1)) * 3;
    const widthAtMid = Math.hypot(
      angular.positionsEcef[rightMid] - angular.positionsEcef[leftMid],
      angular.positionsEcef[rightMid + 1] - angular.positionsEcef[leftMid + 1],
      angular.positionsEcef[rightMid + 2] - angular.positionsEcef[leftMid + 2],
    );
    expect(widthAtMid).toBeGreaterThan(20_000);
  });

  it("clamps far-cone outer edges against nearby neighbor cones so nothing protrudes below", () => {
    const R = EARTH_RADIUS_METERS;
    const deg = Math.PI / 180;
    // City 0 at (0,0), City 1 at (2°E, 0), City 2 (neighbor) at (1°E, 0.3°N) near midpoint
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 2 * deg, 0, 1 * deg, 0.3 * deg]),
    );
    const roadAlpha = 1.1;
    const arcs = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: new Uint32Array([0]),
      edgeDestIndexes: new Uint32Array([1]),
      edgeModeDenseIndexes: new Uint8Array([1]),
      edgeYearBegins: new Int32Array([1900]),
      edgeYearEnds: new Int32Array([2020]),
      modeTerrestrialFlags: new Uint8Array([1, 1]),
      roadDenseIndex: 0,
      year: 2010,
      pointsPerCurve: 9,
      modeAlpha: new Float32Array([roadAlpha, 0.3]),
      modeCount: 2,
      yearIndex: 0,
    });

    const farCone = computeTerrestrialCorridorSurface({
      activeTerrestrialArcCount: arcs.activeTerrestrialArcCount,
      pointsPerCurve: arcs.pointsPerCurve,
      terrestrialArcCenterlineEcef: arcs.terrestrialArcCenterlineEcef,
      terrestrialArcModeDenseIndexes: arcs.terrestrialArcModeDenseIndexes,
      cityNedToEcef,
      cityCount: 3,
      roadAlpha,
      profileMode: "far-cone",
      crossSectionSteps: 4,
      earthRadiusMeters: R,
    });

    // At midpoint s=4, North edge (col = 8, uSigned = +1) is near City 2 (1°E, 0.3°N)
    const cols = 9;
    const vIdx = 4 * cols + (cols - 1);
    const px = farCone.positionsEcef[vIdx * 3 + 0];
    const py = farCone.positionsEcef[vIdx * 3 + 1];
    const pz = farCone.positionsEcef[vIdx * 3 + 2];
    const rVert = Math.hypot(px, py, pz);

    const c2x = cityNedToEcef[2 * 16 + 12];
    const c2y = cityNedToEcef[2 * 16 + 13];
    const c2z = cityNedToEcef[2 * 16 + 14];
    const c2Len = Math.hypot(c2x, c2y, c2z) || 1;
    const dot2 = Math.max(
      -1,
      Math.min(1, (px * c2x + py * c2y + pz * c2z) / (rVert * c2Len)),
    );
    const dist2 = Math.acos(dot2) * R;
    const cone2R = R - Math.min(R * 0.9, dist2 * Math.tan(roadAlpha));
    expect(rVert).toBeGreaterThanOrEqual(cone2R - 1);
  });
});
