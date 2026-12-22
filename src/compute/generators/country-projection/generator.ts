/**
 * @module src/compute/generators/country-projection/generator
 * Stage 2 of `REQ-GEN-022` (`country-projection`):
 * projection-only pass transforming `countryExtrudedLonLat` (`[lonRad, latRad, heightMeters, isExtruded]`)
 * into `countryVertices` (`[x, y, z]` meters) via `mix(projStart, projEnd, percent / 100)`.
 * Country UVs are computed once in `country-tessellation` and never modified here.
 */

import type { ProjectionConfig } from "../../../contracts/index.js";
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

function projectLonLatHeight(
  lon: number,
  lat: number,
  h: number,
  kind: string,
  R: number,
): [number, number, number] {
  if (kind === "equirectangular") {
    return [R * lon, R * lat, h];
  }
  const r = R + h;
  const cosLat = Math.cos(lat);
  return [
    r * cosLat * Math.cos(lon),
    r * cosLat * Math.sin(lon),
    r * Math.sin(lat),
  ];
}

/**
 * Projects `countryExtrudedLonLat` into `countryVertices` (`[x, y, z]` meters).
 */
export function projectCountryVertices(
  input: CountryProjectionInput,
): CountryProjectionResult {
  const { vertexCount, countryExtrudedLonLat, projection } = input;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  const countryVertices = new Float32Array(vertexCount * 3);

  for (let i = 0; i < vertexCount; i += 1) {
    const lon = countryExtrudedLonLat[i * 4 + 0];
    const lat = countryExtrudedLonLat[i * 4 + 1];
    const h = countryExtrudedLonLat[i * 4 + 2];

    const [sx, sy, sz] = projectLonLatHeight(lon, lat, h, projection.start, R);
    if (t <= 0 || projection.start === projection.end) {
      countryVertices[i * 3 + 0] = sx;
      countryVertices[i * 3 + 1] = sy;
      countryVertices[i * 3 + 2] = sz;
    } else {
      const [ex, ey, ez] = projectLonLatHeight(lon, lat, h, projection.end, R);
      countryVertices[i * 3 + 0] = sx + (ex - sx) * t;
      countryVertices[i * 3 + 1] = sy + (ey - sy) * t;
      countryVertices[i * 3 + 2] = sz + (ez - sz) * t;
    }
  }

  return {
    vertexCount,
    countryVertices,
  };
}
