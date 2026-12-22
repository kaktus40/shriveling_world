/**
 * @module tests/generators/static-city-matrices.test
 * RED/GREEN tests for REQ-GEN-007 (`static-city-matrices`):
 * orthonormal NED->ECEF basis (`north x east = down`) and `summit = R * u`
 * in the canonical ECEF frame (`z = sin(lat)`).
 */

import { describe, expect, it } from "vitest";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
  readCityPositionEcef,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-007: static-city-matrices", () => {
  it("builds orthonormal column-major NED->ECEF matrices with north x east = down", () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad, // (0, 0) -> summit = [R, 0, 0]
      90 * degToRad,
      0 * degToRad, // (90E, 0) -> summit = [0, R, 0]
      2.3522 * degToRad,
      48.8566 * degToRad, // Paris
    ]);

    const matrices = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    expect(matrices.length).toBe(3 * 16);

    // City 0 at (lon=0, lat=0): N=(0,0,1), E=(0,1,0), D=(-1,0,0), summit=(R,0,0)
    expect(matrices[0]).toBeCloseTo(0, 10);
    expect(matrices[1]).toBeCloseTo(0, 10);
    expect(matrices[2]).toBeCloseTo(1, 10);
    expect(matrices[4]).toBeCloseTo(0, 10);
    expect(matrices[5]).toBeCloseTo(1, 10);
    expect(matrices[6]).toBeCloseTo(0, 10);
    expect(matrices[8]).toBeCloseTo(-1, 10);
    expect(matrices[9]).toBeCloseTo(0, 10);
    expect(matrices[10]).toBeCloseTo(0, 10);
    expect(readCityPositionEcef(matrices, 0)).toEqual([
      EARTH_RADIUS_METERS,
      0,
      0,
    ]);

    // Check orthonormality and right-handedness (N x E = D) for Paris (index 2)
    const b = 2 * 16;
    const nx = matrices[b + 0];
    const ny = matrices[b + 1];
    const nz = matrices[b + 2];
    const ex = matrices[b + 4];
    const ey = matrices[b + 5];
    const ez = matrices[b + 6];
    const dx = matrices[b + 8];
    const dy = matrices[b + 9];
    const dz = matrices[b + 10];

    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 10);
    expect(Math.hypot(ex, ey, ez)).toBeCloseTo(1, 10);
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(1, 10);
    expect(nx * ex + ny * ey + nz * ez).toBeCloseTo(0, 10);
    expect(ny * ez - nz * ey).toBeCloseTo(dx, 10);
    expect(nz * ex - nx * ez).toBeCloseTo(dy, 10);
    expect(nx * ey - ny * ex).toBeCloseTo(dz, 10);

    const pos = readCityPositionEcef(matrices, 2);
    expect(Math.hypot(pos[0], pos[1], pos[2])).toBeCloseTo(
      EARTH_RADIUS_METERS,
      4,
    );
  });
});
