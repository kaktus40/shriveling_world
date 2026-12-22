/**
 * L8 generator `city-contour-index` (REQ-GEN-005).
 * Assigns each city the first contour ring containing its unit n-vector, or
 * -1 when no contour contains it. Reads compact vec4 contour points
 * (`[x,y,z,contourIndex]`) and city lon/lat radians (float2 stride).
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import type { PreparedCities } from "../../core/data/prepared-data";
import {
  angularDistance,
  lonLatToNvector,
  type NVector,
  pointInSphericalRing,
} from "../../geometry/sphere";
import { RESOURCES } from "../resources";

/** Input contract for `city-contour-index`. */
export interface CityContourIndexInput {
  /** Interleaved city lon/lat in radians (`[lon, lat]`, stride 2). */
  readonly cityLonLat: Float64Array;
  /** Flat vec4 contour points `[x, y, z, contourIndex]`, stride 4. */
  readonly contourPoints: Float64Array;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

/**
 * Packs prepared city coordinates into interleaved lon/lat radians.
 * @param cities - Prepared cities (radians, dense index order).
 * @returns `Float64Array` stride 2 `[lonRad, latRad]`.
 */
export function cityLonLatFromPrepared(cities: PreparedCities): Float64Array {
  const out = new Float64Array(cities.count * 2);
  for (let i = 0; i < cities.count; i += 1) {
    out[i * 2] = cities.longitudeRad[i] as number;
    out[i * 2 + 1] = cities.latitudeRad[i] as number;
  }
  return out;
}

interface ContourRange {
  readonly contourIndex: number;
  readonly startPoint: number;
  readonly endPoint: number;
  readonly center: NVector;
  readonly radius: number;
}

function buildRanges(contourPoints: Float64Array): ContourRange[] {
  if (contourPoints.length % 4 !== 0) {
    throw invalid("contourPoints length must be a multiple of 4");
  }
  const pointCount = contourPoints.length / 4;
  if (pointCount === 0) return [];
  const boundaries: { index: number; start: number; end: number }[] = [];
  let currentContour = 0;
  let start = 0;
  for (let i = 0; i < pointCount; i += 1) {
    const x = contourPoints[i * 4] as number;
    const y = contourPoints[i * 4 + 1] as number;
    const z = contourPoints[i * 4 + 2] as number;
    const w = contourPoints[i * 4 + 3] as number;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(w) ||
      !Number.isInteger(w) ||
      w < 0
    ) {
      throw invalid("Invalid contour point coordinates or contour index");
    }
    if (i === 0) {
      if (w !== 0) throw invalid("First contour index must be 0");
      currentContour = 0;
      start = 0;
      continue;
    }
    if (w !== currentContour) {
      if (w !== currentContour + 1) {
        throw invalid("Contour indices must be sequential and non-decreasing");
      }
      boundaries.push({ index: currentContour, start, end: i });
      currentContour = w;
      start = i;
    }
  }
  boundaries.push({ index: currentContour, start, end: pointCount });

  return boundaries.map((boundary) => {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let p = boundary.start; p < boundary.end; p += 1) {
      sx += contourPoints[p * 4] as number;
      sy += contourPoints[p * 4 + 1] as number;
      sz += contourPoints[p * 4 + 2] as number;
    }
    const length = Math.hypot(sx, sy, sz);
    const center: NVector =
      length > 1e-12
        ? [sx / length, sy / length, sz / length]
        : [
            contourPoints[boundary.start * 4] as number,
            contourPoints[boundary.start * 4 + 1] as number,
            contourPoints[boundary.start * 4 + 2] as number,
          ];
    let radius = 0;
    for (let p = boundary.start; p < boundary.end; p += 1) {
      const point: NVector = [
        contourPoints[p * 4] as number,
        contourPoints[p * 4 + 1] as number,
        contourPoints[p * 4 + 2] as number,
      ];
      radius = Math.max(radius, angularDistance(center, point));
    }
    return {
      contourIndex: boundary.index,
      startPoint: boundary.start,
      endPoint: boundary.end,
      center,
      radius: radius + 1e-12,
    };
  });
}

/**
 * Computes the first containing contour index per city (or -1).
 * Cities use radians lon/lat; contour points are unit n-vectors grouped by
 * their `w` contour index. Boundary points belong to the contour (inside).
 * @param input - City lon/lat and compact contour points.
 * @returns Dense `Int32Array` aligned with city order.
 */
export function computeCityContourIndex(
  input: CityContourIndexInput,
): Int32Array {
  const { cityLonLat, contourPoints } = input;
  if (cityLonLat.length % 2 !== 0) {
    throw invalid("cityLonLat length must be a multiple of 2");
  }
  const ranges = buildRanges(contourPoints);
  const cityCount = cityLonLat.length / 2;
  const result = new Int32Array(cityCount).fill(-1);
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
    if (ranges.length === 0) continue;
    const point = lonLatToNvector(lon, lat);
    for (const range of ranges) {
      if (angularDistance(point, range.center) > range.radius) continue;
      if (
        pointInSphericalRing(
          contourPoints,
          range.startPoint,
          range.endPoint - range.startPoint,
          4,
          point,
        )
      ) {
        result[city] = range.contourIndex;
        break;
      }
    }
  }
  return result;
}

/** Manifest for `city-contour-index` (REQ-GEN-005). */
export const cityContourIndexManifest: GeneratorManifest = {
  id: "city-contour-index",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/city-contour-index.ts",
  inputs: [RESOURCES.cityLonLat, RESOURCES.contourPoints],
  outputs: [RESOURCES.cityContourIndex],
  dependencies: ["contour-nvectors"],
  bindings: [
    { name: "cityLonLat", access: "read", format: "f64x2", location: "cpu" },
    {
      name: "contourPoints",
      access: "read",
      format: "f64x4",
      location: "cpu",
    },
    {
      name: "cityContourIndex",
      access: "write",
      format: "i32",
      location: "cpu",
    },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "index",
    precision: "exact",
    toleranceClass: "exact",
    tieBreak: ["city-index", "contour-index"],
  },
  triggers: ["dataset.source", "contour.points"],
  validation: ["index-in-range-or-minus-one", "spherical-point-in-ring"],
  debug: {
    readback: true,
    timingLabels: ["city-contour-index"],
    metrics: ["cityCount", "contourCount"],
  },
};
