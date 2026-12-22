/**
 * @module src/compute/generators/country-projection/generator
 * Stage 2 of `REQ-GEN-022` (`country-projection`):
 * projection-only pass transforming `countryExtrudedLonLat` (`[lonRad, latRad, heightMeters, isExtruded]`)
 * into `countryVertices` (`[x, y, z]` meters) via `mix(projStart, projEnd, percent / 100)`.
 * Country UVs are computed once in `country-tessellation` and never modified here.
 */

import type { ProjectionConfig } from "../../../contracts/index.js";
import { blendLonLatHeight } from "../../../geometry/projections.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `projectCountryVertices`. */
export interface CountryProjectionInput {
  readonly vertexCount: number;
  readonly countryExtrudedLonLat: Float32Array;
  readonly projection: ProjectionConfig;
  readonly earthRadiusMeters?: number;
}

/** Output of `projectCountryVertices`. */
export interface CountryProjectionResult {
  readonly vertexCount: number;
  readonly countryVertices: Float32Array;
}

/**
 * Projects `countryExtrudedLonLat` into `countryVertices` (`[x, y, z]` meters).
 */
export function projectCountryVertices(
  input: CountryProjectionInput,
): CountryProjectionResult {
  const { vertexCount, countryExtrudedLonLat, projection } = input;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const countryVertices = new Float32Array(vertexCount * 3);

  for (let i = 0; i < vertexCount; i += 1) {
    const lon = countryExtrudedLonLat[i * 4 + 0];
    const lat = countryExtrudedLonLat[i * 4 + 1];
    const h = countryExtrudedLonLat[i * 4 + 2];
    const [px, py, pz] = blendLonLatHeight(lon, lat, h, projection, R);
    countryVertices[i * 3 + 0] = px;
    countryVertices[i * 3 + 1] = py;
    countryVertices[i * 3 + 2] = pz;
  }

  return {
    vertexCount,
    countryVertices,
  };
}
