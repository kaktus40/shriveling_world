import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { computeCrossSection2D } from "../../src/ui/cross-section.js";

describe("REQ-UI-004: Lot 5D 2D Vertical Cross-Section", () => {
  it("computes cone intersection profile and shallower terrestrial arc between two cities", () => {
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, (1 * Math.PI) / 180, 0]),
    );
    const section = computeCrossSection2D({
      cityAIndex: 0,
      cityBIndex: 1,
      cityAName: "CityA",
      cityBName: "CityB",
      cityNedToEcef,
      alphaARad: Math.PI / 4, // tan = 1
      alphaBRad: Math.PI / 4,
      activeEdgeAlphaRad: 0.3,
      activeEdgeModeName: "HST",
      samples: 20,
    });

    const expectedDistKm = ((1 * Math.PI) / 180) * (EARTH_RADIUS_METERS / 1000);
    expect(section.distanceKm).toBeCloseTo(expectedDistKm, 1);
    expect(section.points.length).toBe(21);
    expect(section.points[0].coneDepthKm).toBeCloseTo(0, 6);
    expect(section.points[20].coneDepthKm).toBeCloseTo(0, 6);
    // Midpoint cone depth > 0 and arc depth < cone depth (faster mode is shallower)
    const mid = section.points[10];
    expect(mid.coneDepthKm).toBeCloseTo(expectedDistKm * 0.5, 1);
    expect(mid.arcDepthKm).toBeDefined();
    expect(mid.arcDepthKm ?? Infinity).toBeLessThan(mid.coneDepthKm);
    expect(section.activeEdgeModeName).toBe("HST");
  });
});
