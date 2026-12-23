/**
 * @module tests/ui/glb-exporter.test
 * Unit tests for binary glTF 2.0 (`.glb`) scene model export for Blender.
 */

import { describe, expect, it } from "vitest";
import { EARTH_RADIUS_METERS } from "../../src/compute/generators/static-city-matrices/generator.js";
import { exportSceneToGlb } from "../../src/ui/glb-exporter.js";

describe("GLB scene model export", () => {
  it("emits a valid glTF 2.0 binary with named meshes, materials, TRIANGLES, and LINES", () => {
    const glb = exportSceneToGlb({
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

    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x46546c67); // "glTF"
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(glb.byteLength);

    const jsonLen = dv.getUint32(12, true);
    expect(dv.getUint32(16, true)).toBe(0x4e4f534a); // "JSON"
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)),
    );
    expect(json.asset.version).toBe("2.0");
    expect(json.nodes.map((n: { name: string }) => n.name)).toEqual([
      "cones",
      "countries",
      "curvesShortHaul",
    ]);
    expect(json.meshes[0].primitives[0].mode).toBe(4); // TRIANGLES
    expect(json.meshes[2].primitives[0].mode).toBe(1); // LINES
    expect(dv.getUint32(20 + jsonLen + 4, true)).toBe(0x004e4942); // "BIN\0"
  });
});
