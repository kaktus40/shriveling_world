/**
 * @module src/compute/generators/cone-length-knn-base/generator
 * Option A fused-stream CPU/oracle implementation for `cone-length-knn-base` (`REQ-GEN-008`):
 * streams city pairs directly from `cityNedToEcef` without materializing a `C^2` table,
 * builds a fixed-stride 36-sector spiral KNN base pool, and computes `coneLengthMeters`.
 */

import { MAX_NEIGHBOR_LIMIT } from "../../../contracts/index.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

const TWO_PI = Math.PI * 2;
const UINT32_RANGE = 2 ** 32;

/** Output of `computeConeLengthAndKnnBase`. */
export interface ConeLengthKnnBaseResult {
  readonly cityCount: number;
  readonly neighborLimit: number;
  readonly maxSectors: number;
  readonly coneLengthMeters: number;
  readonly maxPairDistanceRadians: number;
  readonly neighborIndexes: Int32Array;
  readonly neighborDistancesRadians: Float32Array;
  readonly neighborAzimuthBits: Uint32Array;
  readonly neighborCounts: Uint32Array;
}

/** Options for `computeConeLengthAndKnnBase`. */
export interface ConeLengthKnnBaseOptions {
  readonly earthRadiusMeters?: number;
  readonly maxSectors?: number;
  readonly neighborLimit?: number;
}

/** Normalizes an angle in radians to `[0, 2*pi)`. */
export function normalizeAzimuth2Pi(azimuthRadians: number): number {
  const mod = azimuthRadians % TWO_PI;
  const wrapped = mod < 0 ? mod + TWO_PI : mod;
  return wrapped >= TWO_PI ? 0 : wrapped;
}

/**
 * Quantizes an azimuth in radians to canonical ascending unsigned 32-bit bits (`§4.4`).
 */
export function azimuthToUint32Bits(azimuthRadians: number): number {
  const norm = normalizeAzimuth2Pi(azimuthRadians);
  const scaled = Math.floor((norm / TWO_PI) * UINT32_RANGE);
  return Math.min(0xffffffff, Math.max(0, scaled)) >>> 0;
}

/**
 * Streams city pairs from `cityNedToEcef` without allocating a `C^2` table,
 * selects `neighborLimit = min(C - 1, 100)` neighbors in 36-sector spiral order,
 * and computes `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)`.
 */
export function computeConeLengthAndKnnBase(
  cityNedToEcef: Float64Array | Float32Array,
  options: ConeLengthKnnBaseOptions = {},
): ConeLengthKnnBaseResult {
  const cityCount = Math.floor(cityNedToEcef.length / 16);
  const earthRadius = options.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const maxSectors = options.maxSectors ?? 36;
  const neighborLimit =
    cityCount <= 1
      ? 0
      : Math.min(options.neighborLimit ?? MAX_NEIGHBOR_LIMIT, cityCount - 1);

  const totalSlots = cityCount * neighborLimit;
  const neighborIndexes = new Int32Array(totalSlots);
  neighborIndexes.fill(-1);
  const neighborDistancesRadians = new Float32Array(totalSlots);
  const neighborAzimuthBits = new Uint32Array(totalSlots);
  const neighborCounts = new Uint32Array(cityCount);

  if (cityCount < 2) {
    return {
      cityCount,
      neighborLimit,
      maxSectors,
      coneLengthMeters: 0,
      maxPairDistanceRadians: 0,
      neighborIndexes,
      neighborDistancesRadians,
      neighborAzimuthBits,
      neighborCounts,
    };
  }

  // Pre-extract unit direction vectors u_i = normalize(summit_i)
  const ux = new Float64Array(cityCount);
  const uy = new Float64Array(cityCount);
  const uz = new Float64Array(cityCount);
  for (let i = 0; i < cityCount; i += 1) {
    const base = i * 16;
    const sx = cityNedToEcef[base + 12];
    const sy = cityNedToEcef[base + 13];
    const sz = cityNedToEcef[base + 14];
    const len = Math.hypot(sx, sy, sz) || 1;
    ux[i] = sx / len;
    uy[i] = sy / len;
    uz[i] = sz / len;
  }

  let maxPairDistanceRadians = 0;
  // Reusable per-origin candidate arrays avoid allocating O(C^2) JS objects.
  const candDist = new Float64Array(cityCount);
  const candAzBits = new Uint32Array(cityCount);
  const sectorDests: number[][] = Array.from({ length: maxSectors }, () => []);
  const compareDest = (a: number, b: number): number => {
    const da = candDist[a];
    const db = candDist[b];
    if (da !== db) return da - db;
    const aa = candAzBits[a];
    const ab = candAzBits[b];
    if (aa !== ab) return aa - ab;
    return a - b;
  };

  for (let origin = 0; origin < cityCount; origin += 1) {
    for (let s = 0; s < maxSectors; s += 1) {
      sectorDests[s].length = 0;
    }

    const base = origin * 16;
    const nx = cityNedToEcef[base + 0];
    const ny = cityNedToEcef[base + 1];
    const nz = cityNedToEcef[base + 2];
    const ex = cityNedToEcef[base + 4];
    const ey = cityNedToEcef[base + 5];
    const ez = cityNedToEcef[base + 6];
    const uox = ux[origin];
    const uoy = uy[origin];
    const uoz = uz[origin];

    for (let dest = 0; dest < cityCount; dest += 1) {
      if (dest === origin) continue;
      const udx = ux[dest];
      const udy = uy[dest];
      const udz = uz[dest];

      const dot = Math.max(-1, Math.min(1, uox * udx + uoy * udy + uoz * udz));
      const theta = Math.acos(dot);
      if (theta > maxPairDistanceRadians) {
        maxPairDistanceRadians = theta;
      }

      const tx = udx - dot * uox;
      const ty = udy - dot * uoy;
      const tz = udz - dot * uoz;
      const az = normalizeAzimuth2Pi(
        Math.atan2(ex * tx + ey * ty + ez * tz, nx * tx + ny * ty + nz * tz),
      );
      const azBits = azimuthToUint32Bits(az);
      const sector = Math.min(
        maxSectors - 1,
        Math.floor((az * maxSectors) / TWO_PI),
      );
      candDist[dest] = theta;
      candAzBits[dest] = azBits;
      sectorDests[sector].push(dest);
    }

    for (let s = 0; s < maxSectors; s += 1) {
      if (sectorDests[s].length > 1) {
        sectorDests[s].sort(compareDest);
      }
    }

    // Spiral round-robin across sectors
    let collected = 0;
    let depth = 0;
    const outOffset = origin * neighborLimit;
    while (collected < neighborLimit) {
      for (let s = 0; s < maxSectors && collected < neighborLimit; s += 1) {
        const dest = sectorDests[s][depth];
        if (dest === undefined) continue;
        const slot = outOffset + collected;
        neighborIndexes[slot] = dest;
        neighborDistancesRadians[slot] = candDist[dest];
        neighborAzimuthBits[slot] = candAzBits[dest];
        collected += 1;
      }
      depth += 1;
    }
    neighborCounts[origin] = collected;
  }

  const coneLengthMeters =
    earthRadius * Math.min(0.99, 2 * maxPairDistanceRadians);

  return {
    cityCount,
    neighborLimit,
    maxSectors,
    coneLengthMeters,
    maxPairDistanceRadians,
    neighborIndexes,
    neighborDistancesRadians,
    neighborAzimuthBits,
    neighborCounts,
  };
}
