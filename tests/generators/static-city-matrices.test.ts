/**
 * L9 TDD tests for the static-city-matrices generator (REQ-GEN-007).
 * Verifies the 4x4 column-major NED->ECEF matrices (N, E, D, summit columns),
 * orthonormal right-handed bases, deterministic output, and input validation.
 */
import { describe, expect, it } from "vitest";
import { computeStaticCityMatrices } from "../../src/compute/generators/static-city-matrices";
import { DataError } from "../../src/core/data/errors";
import { lonLatToNvector } from "../../src/geometry";

const RADIANS = Math.PI / 180;
const EARTH_RADIUS = 6_371_000;

function cityLonLat(entries: readonly [number, number][]): Float64Array {
  const out = new Float64Array(entries.length * 2);
  entries.forEach(([lonDeg, latDeg], index) => {
    out[index * 2] = lonDeg * RADIANS;
    out[index * 2 + 1] = latDeg * RADIANS;
  });
  return out;
}

function matrixAt(matrices: Float64Array, city: number): number[] {
  return Array.from(matrices.slice(city * 16, city * 16 + 16));
}

function transformPoint(
  matrix: readonly number[],
  ned: readonly [number, number, number],
): [number, number, number] {
  const [n, e, d] = ned;
  return [
    (matrix[0] as number) * n +
      (matrix[4] as number) * e +
      (matrix[8] as number) * d +
      (matrix[12] as number),
    (matrix[1] as number) * n +
      (matrix[5] as number) * e +
      (matrix[9] as number) * d +
      (matrix[13] as number),
    (matrix[2] as number) * n +
      (matrix[6] as number) * e +
      (matrix[10] as number) * d +
      (matrix[14] as number),
  ];
}

describe("REQ-GEN-007 static-city-matrices", () => {
  it("T-REQ-GEN-007-U01 builds NED->ECEF matrices with N,E,D,summit columns", () => {
    const result = computeStaticCityMatrices({
      cityLonLat: cityLonLat([
        [0, 0],
        [90, 0],
        [0, 90],
        [37.5, 48.85],
      ]),
      earthRadius: EARTH_RADIUS,
    });
    expect(result.cityNedToEcef.length).toBe(4 * 16);

    const origin = matrixAt(result.cityNedToEcef, 0);
    expect(origin[0]).toBeCloseTo(0, 12);
    expect(origin[1]).toBeCloseTo(0, 12);
    expect(origin[2]).toBeCloseTo(1, 12);
    expect(origin[3]).toBe(0);
    expect(origin[4]).toBeCloseTo(0, 12);
    expect(origin[5]).toBeCloseTo(1, 12);
    expect(origin[6]).toBeCloseTo(0, 12);
    expect(origin[7]).toBe(0);
    expect(origin[8]).toBeCloseTo(-1, 12);
    expect(origin[9]).toBeCloseTo(0, 12);
    expect(origin[10]).toBeCloseTo(0, 12);
    expect(origin[11]).toBe(0);
    expect(origin[12]).toBeCloseTo(EARTH_RADIUS, 3);
    expect(origin[13]).toBeCloseTo(0, 3);
    expect(origin[14]).toBeCloseTo(0, 3);
    expect(origin[15]).toBe(1);
    const towardNorth = transformPoint(origin, [1, 0, 0]);
    expect(towardNorth[0]).toBeCloseTo(EARTH_RADIUS, 3);
    expect(towardNorth[1]).toBeCloseTo(0, 3);
    expect(towardNorth[2]).toBeCloseTo(1, 3);
    const towardEast = transformPoint(origin, [0, 1, 0]);
    expect(towardEast[0]).toBeCloseTo(EARTH_RADIUS, 3);
    expect(towardEast[1]).toBeCloseTo(1, 3);
    expect(towardEast[2]).toBeCloseTo(0, 3);

    const eastCity = matrixAt(result.cityNedToEcef, 1);
    expect(eastCity[0]).toBeCloseTo(0, 12);
    expect(eastCity[1]).toBeCloseTo(0, 12);
    expect(eastCity[2]).toBeCloseTo(1, 12);
    expect(eastCity[4]).toBeCloseTo(-1, 12);
    expect(eastCity[5]).toBeCloseTo(0, 12);
    expect(eastCity[6]).toBeCloseTo(0, 12);
    expect(eastCity[8]).toBeCloseTo(0, 12);
    expect(eastCity[9]).toBeCloseTo(-1, 12);
    expect(eastCity[10]).toBeCloseTo(0, 12);
    expect(eastCity[12]).toBeCloseTo(0, 3);
    expect(eastCity[13]).toBeCloseTo(EARTH_RADIUS, 3);
    expect(eastCity[14]).toBeCloseTo(0, 3);

    const northPole = matrixAt(result.cityNedToEcef, 2);
    expect(northPole[0]).toBeCloseTo(-1, 12);
    expect(northPole[4]).toBeCloseTo(0, 12);
    expect(northPole[5]).toBeCloseTo(1, 12);
    expect(northPole[8]).toBeCloseTo(0, 12);
    expect(northPole[9]).toBeCloseTo(0, 12);
    expect(northPole[10]).toBeCloseTo(-1, 12);
    expect(northPole[14]).toBeCloseTo(EARTH_RADIUS, 3);

    const cities: [number, number][] = [
      [0, 0],
      [90, 0],
      [0, 90],
      [37.5, 48.85],
    ];
    cities.forEach(([lonDeg, latDeg], city) => {
      const m = matrixAt(result.cityNedToEcef, city);
      const north = [m[0] as number, m[1] as number, m[2] as number];
      const east = [m[4] as number, m[5] as number, m[6] as number];
      const down = [m[8] as number, m[9] as number, m[10] as number];
      for (const vector of [north, east, down]) {
        expect(Math.hypot(...vector)).toBeCloseTo(1, 12);
      }
      const dot = (a: readonly number[], b: readonly number[]) =>
        a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
      expect(dot(north, east)).toBeCloseTo(0, 12);
      expect(dot(north, down)).toBeCloseTo(0, 12);
      expect(dot(east, down)).toBeCloseTo(0, 12);
      const cross = [
        north[1]! * east[2]! - north[2]! * east[1]!,
        north[2]! * east[0]! - north[0]! * east[2]!,
        north[0]! * east[1]! - north[1]! * east[0]!,
      ];
      expect(cross[0]).toBeCloseTo(down[0]!, 12);
      expect(cross[1]).toBeCloseTo(down[1]!, 12);
      expect(cross[2]).toBeCloseTo(down[2]!, 12);
      const unit = lonLatToNvector(lonDeg * RADIANS, latDeg * RADIANS);
      expect(m[12] as number).toBeCloseTo(EARTH_RADIUS * unit[0], 3);
      expect(m[13] as number).toBeCloseTo(EARTH_RADIUS * unit[1], 3);
      expect(m[14] as number).toBeCloseTo(EARTH_RADIUS * unit[2], 3);
      expect(m[3]).toBe(0);
      expect(m[7]).toBe(0);
      expect(m[11]).toBe(0);
      expect(m[15]).toBe(1);
      expect(m.every((value) => Number.isFinite(value))).toBe(true);
    });
  });

  it("T-REQ-GEN-007-U02 is deterministic and handles empty city input", () => {
    const input = {
      cityLonLat: cityLonLat([
        [12.345, -45.678],
        [-120.5, 33.25],
      ]),
      earthRadius: EARTH_RADIUS,
    };
    const first = computeStaticCityMatrices(input);
    const second = computeStaticCityMatrices(input);
    expect(Array.from(second.cityNedToEcef)).toEqual(
      Array.from(first.cityNedToEcef),
    );
    const empty = computeStaticCityMatrices({
      cityLonLat: new Float64Array(),
      earthRadius: EARTH_RADIUS,
    });
    expect(empty.cityNedToEcef.length).toBe(0);
  });

  it("T-REQ-GEN-007-U03 rejects invalid coordinates and earth radius", () => {
    expect(() =>
      computeStaticCityMatrices({
        cityLonLat: new Float64Array([0, 0, 1]),
        earthRadius: EARTH_RADIUS,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeStaticCityMatrices({
        cityLonLat: new Float64Array([Number.NaN, 0]),
        earthRadius: EARTH_RADIUS,
      }),
    ).toThrow(DataError);
    expect(() =>
      computeStaticCityMatrices({
        cityLonLat: new Float64Array([0, Number.POSITIVE_INFINITY]),
        earthRadius: EARTH_RADIUS,
      }),
    ).toThrow(DataError);
    for (const earthRadius of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        computeStaticCityMatrices({
          cityLonLat: cityLonLat([[0, 0]]),
          earthRadius,
        }),
      ).toThrow(DataError);
    }
  });
});
