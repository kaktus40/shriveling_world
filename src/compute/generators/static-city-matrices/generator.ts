/**
 * @module src/compute/generators/static-city-matrices/generator
 * Builds column-major NED->ECEF 4x4 matrices for each city in the canonical
 * right-handed ECEF frame (`z = sin(lat)`, `north x east = down`).
 */

/** Canonical Earth radius in meters. */
export const EARTH_RADIUS_METERS = 6_371_000;

/**
 * Computes column-major NED->ECEF `mat4` matrices (`Float64Array` stride 16)
 * for all cities in `[lonRad, latRad]` order (`REQ-GEN-007`).
 *
 * @param cityLonLatRadians - Interleaved `[lon_0, lat_0, ...]` in radians.
 * @param earthRadiusMeters - Earth radius in meters (default `6_371_000`).
 * @returns Column-major `Float64Array` of length `cityCount * 16`.
 */
export function buildStaticCityMatrices(
  cityLonLatRadians: Float32Array,
  earthRadiusMeters = EARTH_RADIUS_METERS,
): Float64Array {
  const cityCount = Math.floor(cityLonLatRadians.length / 2);
  const matrices = new Float64Array(cityCount * 16);

  for (let i = 0; i < cityCount; i += 1) {
    const lon = cityLonLatRadians[i * 2];
    const lat = cityLonLatRadians[i * 2 + 1];
    const cosLon = Math.cos(lon);
    const sinLon = Math.sin(lon);
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    const base = i * 16;
    // Column 0: North = (-sin(lat)*cos(lon), -sin(lat)*sin(lon), cos(lat), 0)
    matrices[base + 0] = -sinLat * cosLon;
    matrices[base + 1] = -sinLat * sinLon;
    matrices[base + 2] = cosLat;
    matrices[base + 3] = 0;

    // Column 1: East = (-sin(lon), cos(lon), 0, 0)
    matrices[base + 4] = -sinLon;
    matrices[base + 5] = cosLon;
    matrices[base + 6] = 0;
    matrices[base + 7] = 0;

    // Column 2: Down = (-cos(lat)*cos(lon), -cos(lat)*sin(lon), -sin(lat), 0)
    matrices[base + 8] = -cosLat * cosLon;
    matrices[base + 9] = -cosLat * sinLon;
    matrices[base + 10] = -sinLat;
    matrices[base + 11] = 0;

    // Column 3: Summit = R * (cos(lat)*cos(lon), cos(lat)*sin(lon), sin(lat), 1)
    matrices[base + 12] = earthRadiusMeters * cosLat * cosLon;
    matrices[base + 13] = earthRadiusMeters * cosLat * sinLon;
    matrices[base + 14] = earthRadiusMeters * sinLat;
    matrices[base + 15] = 1;
  }

  return matrices;
}

/**
 * Reads a city's ECEF summit translation `[x, y, z]` from `cityNedToEcef`.
 *
 * @param matrices - Column-major `Float64Array` or `Float32Array` stride 16.
 * @param cityIndex - Zero-based city index.
 * @returns `[x, y, z]` in meters.
 */
export function readCityPositionEcef(
  matrices: Float64Array | Float32Array,
  cityIndex: number,
): [number, number, number] {
  const base = cityIndex * 16;
  return [matrices[base + 12], matrices[base + 13], matrices[base + 14]];
}
