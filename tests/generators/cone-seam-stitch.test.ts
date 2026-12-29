/**
 * @module tests/generators/cone-seam-stitch.test
 * Unit tests for `REQ-GEN-026` (`cone-seam-stitch`):
 * inserts exact 3D triple-junction vertices where adjacent cone rays switch
 * target neighbors/borders, eliminating facet chord gaps even at low facet counts.
 */

import { describe, expect, it } from "vitest";
import { computeConeGeometry } from "../../src/compute/generators/cone-geometry/generator.js";
import { computeConeIntersectionsO7 } from "../../src/compute/generators/cone-intersections-o7/generator.js";
import { computeConeSeamStitch } from "../../src/compute/generators/cone-seam-stitch/generator.js";
import { buildConeTopology } from "../../src/compute/generators/cone-topology/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-026: cone-seam-stitch", () => {
  it("inserts 3D triple-junction seam vertices at neighbor transitions", () => {
    const N = 24;
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.04, 0, 0.02, 0.035]),
    );
    const cityCount = 3;
    const coneLengthMeters = EARTH_RADIUS_METERS * 0.5;
    const roadAlpha = Math.PI / 4; // 45 deg

    const raw = computeRawCones({
      cityCount,
      cityNedToEcef,
      annualGlobals: new Float32Array([100, 0, roadAlpha, roadAlpha]),
      modeAlpha: new Float32Array([roadAlpha]),
      modeCount: 1,
      yearIndex: 0,
      year: 2010,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: N,
      coneShapeMode: "road-only",
    });

    const knnSelectedBySector = new Int32Array([1, 2, 0, 2, 0, 1]);
    const o7 = computeConeIntersectionsO7({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: N,
    });

    const tPaysRadians = new Float32Array(cityCount * 360).fill(
      Number.POSITIVE_INFINITY,
    );
    const geom = computeConeGeometry({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: o7.tConesMeters,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      azimuthSampleCount: N,
    });
    const topo = buildConeTopology({ cityCount, azimuthSampleCount: N });

    const stitched = computeConeSeamStitch({
      cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      baseIndexBuffer: topo.coneIndexBuffer,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
    });

    const baseVertCount = cityCount * (N + 1);
    expect(stitched.vertexCount).toBeGreaterThan(baseVertCount);
    expect(stitched.indexBuffer.length).toBeGreaterThan(
      topo.coneIndexBuffer.length,
    );
    expect(stitched.positionsEcef.length).toBe(stitched.vertexCount * 3);
    expect(stitched.uvs.length).toBe(stitched.vertexCount * 2);
  });
});
