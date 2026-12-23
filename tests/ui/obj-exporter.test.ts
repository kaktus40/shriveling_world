/**
 * @module tests/ui/obj-exporter.test
 * Unit tests for Wavefront OBJ + PKZIP (`scene.zip`) scene model export.
 */

import { describe, expect, it } from "vitest";
import { EARTH_RADIUS_METERS } from "../../src/compute/generators/static-city-matrices/generator.js";
import { exportSceneToZip } from "../../src/ui/obj-exporter.js";

describe("OBJ scene model export", () => {
  it("builds a valid PKZIP containing cones, countries, and short/long-haul curve OBJs", () => {
    const zip = exportSceneToZip({
      projection: { start: "globe", end: "globe", percent: 0 },
      zCoeff: 0.25,
      includeCountries: true,
      countries: {
        vertices: new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0.5, 0.5, 0.51, 0.5, 0.5, 0.51]),
      },
      cones: {
        vertices: new Float32Array([
          EARTH_RADIUS_METERS,
          0,
          0,
          EARTH_RADIUS_METERS - 1000,
          500,
          0,
          EARTH_RADIUS_METERS - 1000,
          0,
          500,
        ]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0.5, 0.5, 0.51, 0.5, 0.5, 0.51]),
      },
      curves: {
        activeCurveCount: 1,
        pointsPerCurve: 2,
        vertices: new Float32Array([
          EARTH_RADIUS_METERS,
          0,
          0,
          EARTH_RADIUS_METERS * Math.cos(0.05),
          EARTH_RADIUS_METERS * Math.sin(0.05),
          0,
        ]),
      },
    });

    // PKZIP local header signature 0x04034b50 ("PK\x03\x04")
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);

    const text = new TextDecoder().decode(zip);
    expect(text).toContain("sceneCones.obj");
    expect(text).toContain("country.obj");
    expect(text).toContain("sceneCurvesShortHaul.obj");
    expect(text).toContain("sceneCurvesLongHaul.obj");
    expect(text).toContain("f 1/1 2/2 3/3");
    expect(text).toContain("l 1 2");
  });
});
