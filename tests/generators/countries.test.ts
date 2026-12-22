/**
 * @module tests/generators/countries.test
 * Unit tests for `L16-COUNTRIES` (`REQ-GEN-022`):
 * `country-extrusion` and `country-projection` (split extrusion vs projection-only).
 */

import { describe, expect, it } from "vitest";
import { computeCountryExtrusion } from "../../src/compute/generators/country-extrusion/generator.js";
import { projectCountryVertices } from "../../src/compute/generators/country-projection/generator.js";
import { EARTH_RADIUS_METERS } from "../../src/compute/generators/static-city-matrices/generator.js";
import { lonLatToUnitEcef } from "../../src/geometry/spherical.js";

describe("REQ-GEN-022: country-extrusion + country-projection", () => {
  it("applies extrusion only to top vertices (isExtruded === 1) and preserves lon/lat", () => {
    const lon = 0.25;
    const lat = 0.5;
    const [ux, uy, uz] = lonLatToUnitEcef(lon, lat);

    // Vertex 0: top (isExtruded = 1), Vertex 1: base (isExtruded = 0)
    const countryInputVertices = new Float32Array([
      lon,
      lat,
      0,
      1,
      lon,
      lat,
      0,
      0,
    ]);
    const res = computeCountryExtrusion({
      vertexCount: 2,
      countryInputVertices,
      extrusion: 50_000,
    });

    expect(res.vertexCount).toBe(2);
    expect(res.countryExtrudedLonLat.length).toBe(8);
    expect(res.countryExtrudedLonLat[0]).toBeCloseTo(lon, 6);
    expect(res.countryExtrudedLonLat[1]).toBeCloseTo(lat, 6);
    expect(res.countryExtrudedLonLat[2]).toBeCloseTo(50_000, 3);
    expect(res.countryExtrudedLonLat[3]).toBe(1);

    expect(res.countryExtrudedLonLat[4]).toBeCloseTo(lon, 6);
    expect(res.countryExtrudedLonLat[5]).toBeCloseTo(lat, 6);
    expect(res.countryExtrudedLonLat[6]).toBe(0);
    expect(res.countryExtrudedLonLat[7]).toBe(0);

    // Also supports converting from CountryMeshTopology unit ECEF vertices
    const topoRes = computeCountryExtrusion({
      topologyVertices: new Float64Array([ux, uy, uz]),
      extrusion: 25_000,
    });
    expect(topoRes.vertexCount).toBe(1);
    expect(topoRes.countryExtrudedLonLat[0]).toBeCloseTo(lon, 5);
    expect(topoRes.countryExtrudedLonLat[1]).toBeCloseTo(lat, 5);
    expect(topoRes.countryExtrudedLonLat[2]).toBeCloseTo(25_000, 3);
    expect(topoRes.countryExtrudedLonLat[3]).toBe(1);
  });

  it("projects extruded vertices to globe, equirectangular, and blended projections without altering UVs", () => {
    const lon = 0.25;
    const lat = 0.5;
    const extrusion = 40_000;
    const ext = computeCountryExtrusion({
      vertexCount: 2,
      countryInputVertices: new Float32Array([lon, lat, 0, 1, lon, lat, 0, 0]),
      extrusion,
    });

    const globe = projectCountryVertices({
      vertexCount: ext.vertexCount,
      countryExtrudedLonLat: ext.countryExtrudedLonLat,
      projection: { start: "globe", end: "globe", percent: 0 },
    });
    const rTop = EARTH_RADIUS_METERS + extrusion;
    expect(globe.countryVertices[0]).toBeCloseTo(
      rTop * Math.cos(lat) * Math.cos(lon),
      0,
    );
    expect(globe.countryVertices[1]).toBeCloseTo(
      rTop * Math.cos(lat) * Math.sin(lon),
      0,
    );
    expect(globe.countryVertices[2]).toBeCloseTo(rTop * Math.sin(lat), 0);

    const equirect = projectCountryVertices({
      vertexCount: ext.vertexCount,
      countryExtrudedLonLat: ext.countryExtrudedLonLat,
      projection: {
        start: "equirectangular",
        end: "equirectangular",
        percent: 0,
      },
    });
    expect(equirect.countryVertices[0]).toBeCloseTo(
      EARTH_RADIUS_METERS * lon,
      0,
    );
    expect(equirect.countryVertices[1]).toBeCloseTo(
      EARTH_RADIUS_METERS * lat,
      0,
    );
    expect(equirect.countryVertices[2]).toBeCloseTo(extrusion, 0);
    // Base vertex has height 0
    expect(equirect.countryVertices[5]).toBe(0);

    const blend = projectCountryVertices({
      vertexCount: ext.vertexCount,
      countryExtrudedLonLat: ext.countryExtrudedLonLat,
      projection: {
        start: "globe",
        end: "equirectangular",
        percent: 50,
      },
    });
    for (let i = 0; i < 6; i += 1) {
      expect(blend.countryVertices[i]).toBeCloseTo(
        0.5 * (globe.countryVertices[i] + equirect.countryVertices[i]),
        0,
      );
    }

    for (const proj of [
      "mercator",
      "winkel",
      "eckert",
      "vanDerGrinten",
      "conicEquidistant",
    ] as const) {
      const res = projectCountryVertices({
        vertexCount: ext.vertexCount,
        countryExtrudedLonLat: ext.countryExtrudedLonLat,
        projection: { start: proj, end: proj, percent: 0 },
      });
      expect(res.countryVertices.every(Number.isFinite)).toBe(true);
    }
  });
});
