/**
 * L10 generator `border-raycast-tpays` (REQ-GEN-012).
 * For each city and azimuth sample (`theta_i = 2*pi*i/N`), intersects the
 * great-circle ray plane with country contour edges, keeps the nearest valid
 * forward-side intersection, and outputs angular distance in radians
 * (`[0, pi]`) or `+Infinity` when there is no valid intersection.
 * Contour edges are precomputed once into flat typed arrays; optional
 * `cityContourIndex` restricts each city to its containing contour.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import { readMatrixCities } from "../matrix-cities";
import { RESOURCES } from "../resources";
import type { ContourMeta } from "./contour-nvectors";

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-12;

/** Input contract for `border-raycast-tpays`. */
export interface BorderRaycastTpaysInput {
  readonly cityNedToEcef: Float64Array;
  /** Flat vec4 contour points `[x, y, z, contourIndex]`, stride 4. */
  readonly contourPoints: Float64Array;
  readonly contourMeta: ContourMeta;
  readonly azimuthSampleCount: number;
  /** Optional per-city containing contour index (`-1` => no border). */
  readonly cityContourIndex?: Int32Array;
}

interface EdgeTable {
  readonly ax: Float64Array;
  readonly ay: Float64Array;
  readonly az: Float64Array;
  readonly abx: Float64Array;
  readonly aby: Float64Array;
  readonly abz: Float64Array;
  readonly offsets: Int32Array;
  readonly contourCount: number;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

function clamp(value: number, minValue: number, maxValue: number): number {
  return Math.min(maxValue, Math.max(minValue, value));
}

function validateSampleCount(azimuthSampleCount: number): void {
  if (!Number.isInteger(azimuthSampleCount) || azimuthSampleCount < 1) {
    throw invalid("azimuthSampleCount must be a positive integer");
  }
}

function buildEdgeTable(
  contourPoints: Float64Array,
  contourMeta: ContourMeta,
): EdgeTable {
  if (contourPoints.length % 4 !== 0) {
    throw invalid("contourPoints length must be a multiple of 4");
  }
  const pointCount = contourPoints.length / 4;
  const contourCount = contourMeta.contourCount;
  if (
    !Number.isInteger(contourCount) ||
    contourCount < 0 ||
    contourMeta.pointCount !== pointCount ||
    contourMeta.offsets.length !== contourCount + 1 ||
    contourMeta.featureIndices.length !== contourCount ||
    contourMeta.polygonIndices.length !== contourCount ||
    contourMeta.ringIndices.length !== contourCount
  ) {
    throw invalid("contourMeta shape does not match contourPoints");
  }
  for (let p = 0; p < pointCount; p += 1) {
    const x = contourPoints[p * 4] as number;
    const y = contourPoints[p * 4 + 1] as number;
    const z = contourPoints[p * 4 + 2] as number;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      Math.hypot(x, y, z) <= EPSILON
    ) {
      throw invalid("Invalid contour point coordinates");
    }
  }
  const offsets = new Int32Array(contourCount + 1);
  let previous = 0;
  for (let contour = 0; contour < contourCount; contour += 1) {
    const start = contourMeta.offsets[contour] as number;
    const end = contourMeta.offsets[contour + 1] as number;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start !== previous ||
      end < start ||
      end > pointCount ||
      end - start < 3
    ) {
      throw invalid("Invalid contour offsets");
    }
    offsets[contour] = start;
    offsets[contourCount] = end;
    previous = end;
  }
  if (contourCount === 0 && (contourMeta.offsets[0] as number) !== 0) {
    throw invalid("Invalid contour offsets");
  }
  const ax = new Float64Array(pointCount);
  const ay = new Float64Array(pointCount);
  const az = new Float64Array(pointCount);
  const abx = new Float64Array(pointCount);
  const aby = new Float64Array(pointCount);
  const abz = new Float64Array(pointCount);
  for (let contour = 0; contour < contourCount; contour += 1) {
    const start = offsets[contour] as number;
    const end = offsets[contour + 1] as number;
    for (let p = start; p < end; p += 1) {
      const next = p + 1 === end ? start : p + 1;
      const x = contourPoints[p * 4] as number;
      const y = contourPoints[p * 4 + 1] as number;
      const z = contourPoints[p * 4 + 2] as number;
      ax[p] = x;
      ay[p] = y;
      az[p] = z;
      abx[p] = (contourPoints[next * 4] as number) - x;
      aby[p] = (contourPoints[next * 4 + 1] as number) - y;
      abz[p] = (contourPoints[next * 4 + 2] as number) - z;
    }
  }
  return { ax, ay, az, abx, aby, abz, offsets, contourCount };
}

/**
 * Computes `tPays` angular distances (radians) for each city/azimuth ray.
 * @param input - City matrices, contours, azimuth sample count, optional cities' contour index.
 * @returns Row-major `Float64Array` of length `cityCount * azimuthSampleCount`.
 */
export function computeBorderRaycastTpays(
  input: BorderRaycastTpaysInput,
): Float64Array {
  validateSampleCount(input.azimuthSampleCount);
  const {
    count: cityCount,
    units,
    norths,
    easts,
  } = readMatrixCities(input.cityNedToEcef);
  const cityContourIndex = input.cityContourIndex;
  if (cityContourIndex !== undefined && cityContourIndex.length !== cityCount) {
    throw invalid("cityContourIndex length must match city count");
  }
  const table = buildEdgeTable(input.contourPoints, input.contourMeta);
  const sampleCount = input.azimuthSampleCount;
  const output = new Float64Array(cityCount * sampleCount).fill(
    Number.POSITIVE_INFINITY,
  );
  if (table.contourCount === 0) return output;
  const cosTable = new Float64Array(sampleCount);
  const sinTable = new Float64Array(sampleCount);
  for (let sample = 0; sample < sampleCount; sample += 1) {
    const bearing = (sample * TWO_PI) / sampleCount;
    cosTable[sample] = Math.cos(bearing);
    sinTable[sample] = Math.sin(bearing);
  }
  const { ax, ay, az, abx, aby, abz, offsets } = table;
  for (let city = 0; city < cityCount; city += 1) {
    let contourStart = 0;
    let contourEnd = table.contourCount;
    if (cityContourIndex !== undefined) {
      const selected = cityContourIndex[city] as number;
      if (
        !Number.isInteger(selected) ||
        selected < 0 ||
        selected >= table.contourCount
      ) {
        continue;
      }
      contourStart = selected;
      contourEnd = selected + 1;
    }
    const c3 = city * 3;
    const ux = units[c3] as number;
    const uy = units[c3 + 1] as number;
    const uz = units[c3 + 2] as number;
    const nx = norths[c3] as number;
    const ny = norths[c3 + 1] as number;
    const nz = norths[c3 + 2] as number;
    const ex = easts[c3] as number;
    const ey = easts[c3 + 1] as number;
    const ez = easts[c3 + 2] as number;
    const cityBase = city * sampleCount;
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const cosA = cosTable[sample] as number;
      const sinA = sinTable[sample] as number;
      const dx = cosA * nx + sinA * ex;
      const dy = cosA * ny + sinA * ey;
      const dz = cosA * nz + sinA * ez;
      let gx = uy * dz - uz * dy;
      let gy = uz * dx - ux * dz;
      let gz = ux * dy - uy * dx;
      const gLen = Math.sqrt(gx * gx + gy * gy + gz * gz);
      if (gLen <= EPSILON) continue;
      gx /= gLen;
      gy /= gLen;
      gz /= gLen;
      let minDistance = Number.POSITIVE_INFINITY;
      for (let contour = contourStart; contour < contourEnd; contour += 1) {
        const start = offsets[contour] as number;
        const end = offsets[contour + 1] as number;
        for (let p = start; p < end; p += 1) {
          const aDot =
            (ax[p] as number) * gx +
            (ay[p] as number) * gy +
            (az[p] as number) * gz;
          const denom =
            (abx[p] as number) * gx +
            (aby[p] as number) * gy +
            (abz[p] as number) * gz;
          if (Math.abs(denom) <= EPSILON) continue;
          const k = -aDot / denom;
          if (k < 0 || k > 1) continue;
          const ix = (ax[p] as number) + k * (abx[p] as number);
          const iy = (ay[p] as number) + k * (aby[p] as number);
          const iz = (az[p] as number) + k * (abz[p] as number);
          const iLen = Math.sqrt(ix * ix + iy * iy + iz * iz);
          if (iLen <= EPSILON) continue;
          const px = ix / iLen;
          const py = iy / iLen;
          const pz = iz / iLen;
          if (px * dx + py * dy + pz * dz <= 0) continue;
          const distance = Math.acos(clamp(ux * px + uy * py + uz * pz, -1, 1));
          if (distance < minDistance) minDistance = distance;
        }
      }
      output[cityBase + sample] = minDistance;
    }
  }
  return output;
}

/** Manifest for `border-raycast-tpays` (REQ-GEN-012). */
export const borderRaycastTpaysManifest: GeneratorManifest = {
  id: "border-raycast-tpays",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/border-raycast-tpays.ts",
  inputs: [
    RESOURCES.cityNedToEcef,
    RESOURCES.contourPoints,
    RESOURCES.contourMeta,
    RESOURCES.azimuthSampleCount,
  ],
  outputs: [RESOURCES.tPaysRadians],
  dependencies: ["contour-nvectors", "static-city-matrices"],
  bindings: [
    {
      name: "cityNedToEcef",
      access: "read",
      format: "f64x16",
      location: "cpu",
    },
    {
      name: "contourPoints",
      access: "read",
      format: "f64x4",
      location: "cpu",
    },
    { name: "contourMeta", access: "read", format: "struct", location: "cpu" },
    {
      name: "azimuthSampleCount",
      access: "read",
      format: "i32",
      location: "cpu",
    },
    { name: "tPaysRadians", access: "write", format: "f64[]", location: "cpu" },
  ],
  scopes: ["dataset", "topology"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "radians",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: ["city-index", "azimuth-sample-index", "nearest-distance"],
  },
  triggers: ["dataset.source", "contour.points", "raycast.azimuthSampleCount"],
  validation: [
    "angle-in-range-or-infinity",
    "azimuth-side-validity",
    "finite-or-infinity",
  ],
  debug: {
    readback: true,
    timingLabels: ["border-raycast-tpays"],
    metrics: ["cityCount", "azimuthSampleCount"],
  },
};
