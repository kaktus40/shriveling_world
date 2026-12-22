/**
 * @module tests/geometry/projections.test
 * Unit tests for all 7 historical geographic projections (`src/geometry/projections.ts`)
 * and their integration across `country-projection`, `cone-projection`, and `curve-projection`.
 */

import { describe, expect, it } from "vitest";
import { projectConeVertices } from "../../src/compute/generators/cone-projection/generator.js";
import { projectCountryVertices } from "../../src/compute/generators/country-projection/generator.js";
import { projectCurveVertices } from "../../src/compute/generators/curve-projection/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import {
  blendLonLatHeight,
  PROJECTION_IDS,
  projectLonLatHeight,
} from "../../src/geometry/projections.js";

describe("Historical geographic projections (7 modes + blending)", () => {
  it("supports all 7 projections with finite deterministic outputs and exact special cases", () => {
    expect(PROJECTION_IDS).toEqual([
      "globe",
      "equirectangular",
      "mercator",
      "winkel",
      "eckert",
      "vanDerGrinten",
      "conicEquidistant",
    ]);

    const R = EARTH_RADIUS_METERS;
    const lon = 0.25;
    const lat = 0.45;
    const h = 15_000;

    // Equirectangular
    const eq = projectLonLatHeight(lon, lat, h, "equirectangular", R);
    expect(eq[0]).toBeCloseTo(R * lon, 3);
    expect(eq[1]).toBeCloseTo(R * lat, 3);
    expect(eq[2]).toBe(h);

    // Mercator
    const merc = projectLonLatHeight(lon, lat, h, "mercator", R);
    expect(merc[0]).toBeCloseTo(R * lon, 3);
    expect(merc[1]).toBeCloseTo(
      R * Math.log(Math.tan(Math.PI / 4 + lat / 2)),
      3,
    );
    expect(merc[2]).toBe(h);

    // Van der Grinten edge cases (lon=0, lat=0) & general point
    expect(projectLonLatHeight(0, 0, h, "vanDerGrinten", R)).toEqual([0, 0, h]);
    expect(projectLonLatHeight(lon, 0, h, "vanDerGrinten", R)[1]).toBe(0);

    // All 7 projections produce finite results & smooth 50% blend
    for (const id of PROJECTION_IDS) {
      const p = projectLonLatHeight(lon, lat, h, id, R);
      expect(p.every(Number.isFinite)).toBe(true);

      const g = projectLonLatHeight(lon, lat, h, "globe", R);
      const mid = blendLonLatHeight(
        lon,
        lat,
        h,
        { start: "globe", end: id, percent: 50 },
        R,
      );
      expect(mid[0]).toBeCloseTo(0.5 * (g[0] + p[0]), 1);
      expect(mid[1]).toBeCloseTo(0.5 * (g[1] + p[1]), 1);
      expect(mid[2]).toBeCloseTo(0.5 * (g[2] + p[2]), 1);
    }
  });

  it("projects country, cone, and curve vertices across all 7 projections", () => {
    const cityLonLat = new Float32Array([0.1, 0.7]);
    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const coneRim = new Float32Array([
      matrices[12] + 1000,
      matrices[13] + 1000,
      matrices[14],
      1,
    ]);
    const curveCenterline = new Float32Array([
      matrices[12],
      matrices[13],
      matrices[14],
      0,
      matrices[12] + 2000,
      matrices[13] + 2000,
      matrices[14],
      1,
    ]);
    const countryLonLat = new Float32Array([0.1, 0.7, 5000, 1]);

    for (const proj of PROJECTION_IDS) {
      const cRes = projectCountryVertices({
        vertexCount: 1,
        countryExtrudedLonLat: countryLonLat,
        projection: { start: "globe", end: proj, percent: 100 },
      });
      expect(cRes.countryVertices.every(Number.isFinite)).toBe(true);

      const coneRes = projectConeVertices({
        cityCount: 1,
        azimuthSampleCount: 1,
        cityNedToEcef: matrices,
        coneFinalEcef: coneRim,
        projection: { start: "globe", end: proj, percent: 100 },
      });
      expect(coneRes.coneVertices.every(Number.isFinite)).toBe(true);

      const curveRes = projectCurveVertices({
        activeCurveCount: 1,
        pointsPerCurve: 2,
        curveCenterlineEcef: curveCenterline,
        curveRenderMode: "polyline",
        curveTubeRadius: 500,
        projection: { start: "globe", end: proj, percent: 100 },
      });
      expect(curveRes.curveVertices.every(Number.isFinite)).toBe(true);
    }
  });
});
