/**
 * Shared adapter from compact prepared cities to interleaved lon/lat radians.
 * Used by city-contour-index and static-city-matrices without duplicating the
 * stride-2 packing rule.
 */
import type { PreparedCities } from "../core/data/prepared-data";

/**
 * Packs prepared city coordinates into interleaved lon/lat radians.
 * @param cities - Prepared cities (radians, dense index order).
 * @returns `Float64Array` stride 2 `[lonRad, latRad]` aligned with city index.
 */
export function cityLonLatFromPrepared(cities: PreparedCities): Float64Array {
  const out = new Float64Array(cities.count * 2);
  for (let i = 0; i < cities.count; i += 1) {
    out[i * 2] = cities.longitudeRad[i] as number;
    out[i * 2 + 1] = cities.latitudeRad[i] as number;
  }
  return out;
}
