/**
 * @module tests/generators/cone-geometry-projection.test
 * RED/GREEN tests for REQ-GEN-017 (`cone-geometry` + `cone-projection`):
 * `VI = R * sin(tPays) / cos(tPays - alpha)` restriction modes, `coneFinalEcef`,
 * `coneUvs`, and projection-only `coneVertices`.
 */

import { describe, expect, it } from "vitest";
import { computeConeGeometry } from "../../src/compute/generators/cone-geometry/generator.js";
import { projectConeVertices } from "../../src/compute/generators/cone-projection/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";
import { TPAYS_AZIMUTH_SAMPLE_COUNT } from "../../src/contracts/index.js";

describe("REQ-GEN-017: cone-geometry & cone-projection", () => {
  it("applies VI restriction modes in cone-geometry and projects vertices in cone-projection", () => {
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0]),
      EARTH_RADIUS_METERS,
    );
    const raw = computeRawCones({
      cityCount: 1,
      cityNedToEcef: matrices,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 500_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 4,
    });

    const tPays360 = new Float32Array(TPAYS_AZIMUTH_SAMPLE_COUNT);
    tPays360.fill(0.02); // ~1.146°
    const tConesMeters = new Float32Array([200_000, 600_000, 600_000, 600_000]);

    const geomCountries = computeConeGeometry({
      cityCount: 1,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters,
      tPaysRadians: tPays360,
      coneRestrictionMode: "countries-only",
      azimuthSampleCount: 4,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    const expectedVi =
      (EARTH_RADIUS_METERS * Math.sin(0.02)) / Math.cos(0.02 - 0.5);
    const ray0Len = Math.hypot(
      geomCountries.coneFinalEcef[0] - matrices[12],
      geomCountries.coneFinalEcef[1] - matrices[13],
      geomCountries.coneFinalEcef[2] - matrices[14],
    );
    expect(ray0Len).toBeCloseTo(expectedVi, 0);

    // countries-and-cones picks min(t_raw=500km, tCones=200km, VI~145km) for ray 0
    const geomBoth = computeConeGeometry({
      cityCount: 1,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters,
      tPaysRadians: tPays360,
      coneRestrictionMode: "countries-and-cones",
      azimuthSampleCount: 4,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(geomBoth.coneUvs.length).toBe(4 * 2);

    const projected = projectConeVertices({
      cityCount: 1,
      cityNedToEcef: matrices,
      coneFinalEcef: geomBoth.coneFinalEcef,
      azimuthSampleCount: 4,
      projection: { start: "globe", end: "equirectangular", percent: 0 },
    });
    // 1 city * (1 apex + 4 rim) * 3 coords = 15 floats
    expect(projected.coneVertices.length).toBe(15);
    expect(projected.coneVertices[0]).toBeCloseTo(matrices[12], 1);

    const projectedEquirect = projectConeVertices({
      cityCount: 1,
      cityNedToEcef: matrices,
      coneFinalEcef: geomBoth.coneFinalEcef,
      azimuthSampleCount: 4,
      projection: { start: "globe", end: "equirectangular", percent: 100 },
    });
    // City 0 is at (lon=0, lat=0) => equirectangular apex ~ (0, 0, 0)
    expect(Math.abs(projectedEquirect.coneVertices[0])).toBeLessThan(1);
    expect(Math.abs(projectedEquirect.coneVertices[1])).toBeLessThan(1);
  });
});
