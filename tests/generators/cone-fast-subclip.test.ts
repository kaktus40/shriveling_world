/**
 * @module tests/generators/cone-fast-subclip.test
 * RED/GREEN tests for REQ-GEN-032 (`cone-fast-subclip`):
 * clips fast-cone rim vertices that pass underneath a slower neighbor cone's
 * clipped footprint (e.g. Dresden/Berlin border) while preserving engulfed
 * bypasses where the fast cone continues beyond the slow cone's rim (Koln/Bonn).
 */

import { describe, expect, it } from "vitest";
import { computeConeFastSubclip } from "../../src/compute/generators/cone-fast-subclip/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

function makeConeRim(
  matrices: Float64Array | Float32Array,
  cityIndex: number,
  N: number,
  alpha: number,
  rayLenMeters: number,
  out: Float32Array,
  alphaOut: Float32Array,
): void {
  const mb = cityIndex * 16;
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  for (let r = 0; r < N; r += 1) {
    alphaOut[cityIndex * N + r] = alpha;
    const th = (r * Math.PI * 2) / N;
    const vx = rayLenMeters * cosA * Math.cos(th);
    const vy = rayLenMeters * cosA * Math.sin(th);
    const vz = rayLenMeters * sinA;
    const idx = (cityIndex * N + r) * 4;
    out[idx + 0] =
      matrices[mb + 0] * vx +
      matrices[mb + 4] * vy +
      matrices[mb + 8] * vz +
      matrices[mb + 12];
    out[idx + 1] =
      matrices[mb + 1] * vx +
      matrices[mb + 5] * vy +
      matrices[mb + 9] * vz +
      matrices[mb + 13];
    out[idx + 2] =
      matrices[mb + 2] * vx +
      matrices[mb + 6] * vy +
      matrices[mb + 10] * vz +
      matrices[mb + 14];
    out[idx + 3] = 1;
  }
}

describe("REQ-GEN-032: cone-fast-subclip", () => {
  it("clips fast cone rim buried inside a slow neighbor's footprint (Dresden/Berlin)", () => {
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.015, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 24;
    const coneFinalEcef = new Float32Array(2 * N * 4);
    const coneAlphaByRay = new Float32Array(2 * N);
    // City 0 (Berlin, fast): alpha = 1.0 rad, ray 190 km ending 7 km past City 1 (~95.5 km) underneath City 1
    makeConeRim(matrices, 0, N, 1.0, 190_000, coneFinalEcef, coneAlphaByRay);
    // City 1 (Dresden, slow): alpha = 1.4 rad, footprint 400 km covering the border
    makeConeRim(matrices, 1, N, 1.4, 400_000, coneFinalEcef, coneAlphaByRay);

    const res = computeConeFastSubclip({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      coneAlphaByRay,
      coneFinalEcef,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
    });

    // Ray r=6 points East toward city 1: wait r=0 is North (cos=1, sin=0), r=6 is East (cos=0, sin=1)
    const eastIdx = (0 * N + 6) * 4;
    const origLen = Math.hypot(
      coneFinalEcef[eastIdx] - matrices[12],
      coneFinalEcef[eastIdx + 1] - matrices[13],
      coneFinalEcef[eastIdx + 2] - matrices[14],
    );
    const clippedLen = Math.hypot(
      res.coneFinalEcef[eastIdx] - matrices[12],
      res.coneFinalEcef[eastIdx + 1] - matrices[13],
      res.coneFinalEcef[eastIdx + 2] - matrices[14],
    );
    expect(res.clippedCount).toBeGreaterThan(0);
    expect(clippedLen).toBeLessThan(origLen);
  });

  it("preserves fast cone rim beyond a small engulfed slow cone (Koln/Bonn)", () => {
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.005, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 24;
    const coneFinalEcef = new Float32Array(2 * N * 4);
    const coneAlphaByRay = new Float32Array(2 * N);
    // City 0 (Koln, fast): alpha = 1.0 rad, long ray 200 km well beyond Bonn (~32 km)
    makeConeRim(matrices, 0, N, 1.0, 200_000, coneFinalEcef, coneAlphaByRay);
    // City 1 (Bonn, slow): alpha = 1.4 rad, small clipped footprint 15 km
    makeConeRim(matrices, 1, N, 1.4, 15_000, coneFinalEcef, coneAlphaByRay);

    const res = computeConeFastSubclip({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      coneAlphaByRay,
      coneFinalEcef,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
    });

    const eastIdx = (0 * N + 6) * 4;
    expect(res.coneFinalEcef[eastIdx]).toBeCloseTo(coneFinalEcef[eastIdx], 2);
    expect(res.coneFinalEcef[eastIdx + 1]).toBeCloseTo(
      coneFinalEcef[eastIdx + 1],
      2,
    );
    expect(res.coneFinalEcef[eastIdx + 2]).toBeCloseTo(
      coneFinalEcef[eastIdx + 2],
      2,
    );
  });
});
