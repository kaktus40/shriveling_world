/**
 * L9 generator `static-city-matrices` (REQ-GEN-007).
 * Builds one column-major 4x4 NED->ECEF matrix per city from lon/lat radians:
 * columns are North, East, Down unit axes and the summit position `R*u`.
 * For a NED offset `(n, e, d)`, `M * (n, e, d, 1) = summit + n*N + e*E + d*D`.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import { lonLatToNvector, nedBasis } from "../../geometry/sphere";
import { RESOURCES } from "../resources";

/** Input contract for `static-city-matrices`. */
export interface StaticCityMatricesInput {
  /** Interleaved city lon/lat in radians (`[lon, lat]`, stride 2). */
  readonly cityLonLat: Float64Array;
  /** Earth radius in meters (finite, positive). */
  readonly earthRadius: number;
}

/** Output of `static-city-matrices`. */
export interface StaticCityMatricesResult {
  /** Column-major `mat4` per city, stride 16 (`N, E, D, summit`). */
  readonly cityNedToEcef: Float64Array;
}

const MATRIX_STRIDE = 16;

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

/**
 * Computes deterministic NED->ECEF matrices for all cities.
 * @param input - Interleaved lon/lat radians and Earth radius in meters.
 * @returns Column-major `Float64Array` with 16 values per city.
 */
export function computeStaticCityMatrices(
  input: StaticCityMatricesInput,
): StaticCityMatricesResult {
  const { cityLonLat, earthRadius } = input;
  if (!Number.isFinite(earthRadius) || earthRadius <= 0) {
    throw invalid("earthRadius must be finite and positive");
  }
  if (cityLonLat.length % 2 !== 0) {
    throw invalid("cityLonLat length must be a multiple of 2");
  }
  const cityCount = cityLonLat.length / 2;
  const cityNedToEcef = new Float64Array(cityCount * MATRIX_STRIDE);
  for (let city = 0; city < cityCount; city += 1) {
    const lon = cityLonLat[city * 2] as number;
    const lat = cityLonLat[city * 2 + 1] as number;
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > Math.PI / 2 + 1e-12
    ) {
      throw invalid("Invalid city lon/lat coordinates");
    }
    const basis = nedBasis(lon, lat);
    const unit = lonLatToNvector(lon, lat);
    const offset = city * MATRIX_STRIDE;
    // Column 0: North.
    cityNedToEcef[offset] = basis.north[0];
    cityNedToEcef[offset + 1] = basis.north[1];
    cityNedToEcef[offset + 2] = basis.north[2];
    cityNedToEcef[offset + 3] = 0;
    // Column 1: East.
    cityNedToEcef[offset + 4] = basis.east[0];
    cityNedToEcef[offset + 5] = basis.east[1];
    cityNedToEcef[offset + 6] = basis.east[2];
    cityNedToEcef[offset + 7] = 0;
    // Column 2: Down.
    cityNedToEcef[offset + 8] = basis.down[0];
    cityNedToEcef[offset + 9] = basis.down[1];
    cityNedToEcef[offset + 10] = basis.down[2];
    cityNedToEcef[offset + 11] = 0;
    // Column 3: summit in ECEF meters.
    cityNedToEcef[offset + 12] = earthRadius * unit[0];
    cityNedToEcef[offset + 13] = earthRadius * unit[1];
    cityNedToEcef[offset + 14] = earthRadius * unit[2];
    cityNedToEcef[offset + 15] = 1;
  }
  return { cityNedToEcef };
}

/** Manifest for `static-city-matrices` (REQ-GEN-007). */
export const staticCityMatricesManifest: GeneratorManifest = {
  id: "static-city-matrices",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/static-city-matrices.ts",
  inputs: [RESOURCES.cityLonLat, RESOURCES.earthRadius],
  outputs: [RESOURCES.cityNedToEcef],
  dependencies: [],
  bindings: [
    { name: "cityLonLat", access: "read", format: "f64x2", location: "cpu" },
    { name: "earthRadius", access: "read", format: "f64", location: "cpu" },
    {
      name: "cityNedToEcef",
      access: "write",
      format: "f64x16",
      location: "cpu",
    },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "meters,unit-vectors",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: ["city-index"],
  },
  triggers: ["dataset.source", "earth.radius"],
  validation: ["column-major-mat4", "orthonormal-ned-basis", "finite-matrix"],
  debug: {
    readback: true,
    timingLabels: ["static-city-matrices"],
    metrics: ["cityCount"],
  },
};
