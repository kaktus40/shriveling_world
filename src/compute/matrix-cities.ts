/**
 * Shared reader/validator for column-major city NED->ECEF matrix arrays.
 * Produces flat typed-array tables (`units`, `norths`, `easts`) so downstream
 * generators avoid per-city object/array allocations.
 */
import { DataError } from "../core/data/errors";

/** Flat typed tables extracted from `cityNedToEcef` matrices. */
export interface MatrixCities {
  readonly count: number;
  readonly earthRadius: number;
  /** Interleaved unit summit vectors `[x, y, z]` per city. */
  readonly units: Float64Array;
  /** Interleaved North basis columns `[x, y, z]` per city. */
  readonly norths: Float64Array;
  /** Interleaved East basis columns `[x, y, z]` per city. */
  readonly easts: Float64Array;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

/**
 * Validates a column-major `mat4` city array and extracts unit/basis tables.
 * @param cityNedToEcef - `Float64Array` stride 16 (`N, E, D, summit`).
 * @returns Flat city tables, count, and consistent Earth radius in meters.
 */
export function readMatrixCities(cityNedToEcef: Float64Array): MatrixCities {
  if (cityNedToEcef.length % 16 !== 0) {
    throw invalid("cityNedToEcef length must be a multiple of 16");
  }
  const count = cityNedToEcef.length / 16;
  const units = new Float64Array(count * 3);
  const norths = new Float64Array(count * 3);
  const easts = new Float64Array(count * 3);
  let earthRadius: number | undefined;
  for (let city = 0; city < count; city += 1) {
    const offset = city * 16;
    for (let i = 0; i < 16; i += 1) {
      if (!Number.isFinite(cityNedToEcef[offset + i] as number)) {
        throw invalid("cityNedToEcef contains non-finite values");
      }
    }
    const sx = cityNedToEcef[offset + 12] as number;
    const sy = cityNedToEcef[offset + 13] as number;
    const sz = cityNedToEcef[offset + 14] as number;
    const radius = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (radius <= 1e-9) {
      throw invalid("cityNedToEcef summit must be non-zero");
    }
    if (earthRadius === undefined) {
      earthRadius = radius;
    } else if (Math.abs(radius - earthRadius) > 1e-6 * earthRadius) {
      throw invalid("cityNedToEcef matrices must use one Earth radius");
    }
    const nx = cityNedToEcef[offset] as number;
    const ny = cityNedToEcef[offset + 1] as number;
    const nz = cityNedToEcef[offset + 2] as number;
    const ex = cityNedToEcef[offset + 4] as number;
    const ey = cityNedToEcef[offset + 5] as number;
    const ez = cityNedToEcef[offset + 6] as number;
    const northLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const eastLen = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (northLen <= 1e-12 || eastLen <= 1e-12) {
      throw invalid("cityNedToEcef NED basis must be non-zero");
    }
    const u = city * 3;
    units[u] = sx / radius;
    units[u + 1] = sy / radius;
    units[u + 2] = sz / radius;
    norths[u] = nx;
    norths[u + 1] = ny;
    norths[u + 2] = nz;
    easts[u] = ex;
    easts[u + 1] = ey;
    easts[u + 2] = ez;
  }
  return { count, earthRadius: earthRadius ?? 1, units, norths, easts };
}
