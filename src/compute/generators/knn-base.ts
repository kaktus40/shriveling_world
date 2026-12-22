/**
 * L9 generator `cone-length-knn-base` (REQ-GEN-008).
 * Exhaustively scans all city pairs (streamed per origin, no persistent dense
 * pairwise table), computes spherical distance and local-NED azimuth, keeps
 * best candidates per sector by `(distanceRadians, azimuthBits, cityIndex)`,
 * and builds a compact `cityCount x neighborLimit` pool in spiral order
 * (round-robin over sectors by depth). Also computes the global
 * `coneLengthMeters = R * min(0.99, 2 * maxPairDistanceRadians)`.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import { RESOURCES } from "../resources";

const TWO_PI = Math.PI * 2;
const MAX_PAIR_DISTANCE_RATIO = 0.99;
const MAX_NEIGHBOR_LIMIT = 100;
const MAX_SECTOR_LIMIT = 65_535;
const DEFAULT_MAX_SECTORS = 36;
const UINT32_RANGE = 0x1_0000_0000;
const UINT32_MAX = 0xffff_ffff;

/** Input contract for `cone-length-knn-base`. */
export interface ConeLengthKnnBaseInput {
  /** Column-major NED->ECEF `mat4` per city (stride 16). */
  readonly cityNedToEcef: Float64Array;
  /** Number of base sectors (default 36). */
  readonly maxSectors?: number;
  /** Fixed pool stride per city (default `min(cityCount - 1, 100)`). */
  readonly neighborLimit?: number;
}

/** Compact base neighbor pool indexed by `originCityIndex * neighborLimit + slot`. */
export interface KnnBasePool {
  readonly cityCount: number;
  readonly maxSectors: number;
  readonly neighborLimit: number;
  /** Valid selected slot count per origin city. */
  readonly counts: Uint32Array;
  readonly destinationCityIndex: Uint32Array;
  readonly distanceRadians: Float64Array;
  readonly azimuthRadians: Float64Array;
  /** Unsigned 32-bit azimuth quantization used for deterministic tie-breaks. */
  readonly azimuthBits: Uint32Array;
  /** Base sector index in `[0, maxSectors)`. */
  readonly sectorIndices: Uint16Array;
}

/** Output of `cone-length-knn-base`. */
export interface ConeLengthKnnBaseResult {
  /** Global cone length in meters. */
  readonly coneLengthMeters: number;
  readonly knnBasePool: KnnBasePool;
}

interface MatrixCities {
  readonly count: number;
  readonly earthRadius: number;
  /** Interleaved unit summit vectors `[x, y, z]` per city. */
  readonly units: Float64Array;
  /** Interleaved North basis columns `[x, y, z]` per city. */
  readonly norths: Float64Array;
  /** Interleaved East basis columns `[x, y, z]` per city. */
  readonly easts: Float64Array;
}

interface Candidate {
  readonly destination: number;
  readonly distance: number;
  readonly azimuth: number;
  readonly azimuthBits: number;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

function clamp(value: number, minValue: number, maxValue: number): number {
  return Math.min(maxValue, Math.max(minValue, value));
}

/**
 * Quantizes an azimuth in radians to unsigned 32-bit ascending bits.
 * Mapping: `floor(normalize(azimuth) / (2*pi) * 2^32)`, clamped to uint32.
 * @param azimuthRadians - Azimuth in radians (normalized modulo `2*pi`).
 * @returns Unsigned 32-bit integer preserving ascending azimuth order.
 */
export function azimuthBitsFromRadians(azimuthRadians: number): number {
  if (!Number.isFinite(azimuthRadians)) {
    throw invalid("azimuth must be finite");
  }
  let normalized = azimuthRadians % TWO_PI;
  if (normalized < 0) normalized += TWO_PI;
  const scaled = Math.floor((normalized / TWO_PI) * UINT32_RANGE);
  return Math.min(UINT32_MAX, Math.max(0, scaled));
}

function readMatrixCities(cityNedToEcef: Float64Array): MatrixCities {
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

function compareCandidates(left: Candidate, right: Candidate): number {
  return (
    left.distance - right.distance ||
    left.azimuthBits - right.azimuthBits ||
    left.destination - right.destination
  );
}

function isBetterThanWorst(
  distance: number,
  azimuthBits: number,
  destination: number,
  worst: Candidate,
): boolean {
  return (
    distance < worst.distance ||
    (distance === worst.distance &&
      (azimuthBits < worst.azimuthBits ||
        (azimuthBits === worst.azimuthBits && destination < worst.destination)))
  );
}

// Bounded per-sector max-heap: root is the worst kept candidate.
function siftUp(heap: Candidate[], start: number): void {
  let index = start;
  while (index > 0) {
    const parentIndex = (index - 1) >> 1;
    const parent = heap[parentIndex] as Candidate;
    const current = heap[index] as Candidate;
    if (compareCandidates(current, parent) <= 0) break;
    heap[parentIndex] = current;
    heap[index] = parent;
    index = parentIndex;
  }
}

function siftDown(heap: Candidate[], start: number): void {
  const length = heap.length;
  let index = start;
  for (;;) {
    const left = index * 2 + 1;
    if (left >= length) break;
    const right = left + 1;
    let worst = left;
    if (
      right < length &&
      compareCandidates(heap[right] as Candidate, heap[left] as Candidate) > 0
    ) {
      worst = right;
    }
    const current = heap[index] as Candidate;
    const worstCandidate = heap[worst] as Candidate;
    if (compareCandidates(worstCandidate, current) <= 0) break;
    heap[index] = worstCandidate;
    heap[worst] = current;
    index = worst;
  }
}

function addCandidate(
  heap: Candidate[],
  limit: number,
  candidate: Candidate,
): void {
  if (heap.length < limit) {
    heap.push(candidate);
    siftUp(heap, heap.length - 1);
    return;
  }
  if (
    !isBetterThanWorst(
      candidate.distance,
      candidate.azimuthBits,
      candidate.destination,
      heap[0] as Candidate,
    )
  ) {
    return;
  }
  heap[0] = candidate;
  siftDown(heap, 0);
}

function validateSectorCount(maxSectors: number | undefined): number {
  const sectors = maxSectors ?? DEFAULT_MAX_SECTORS;
  if (!Number.isInteger(sectors) || sectors < 1 || sectors > MAX_SECTOR_LIMIT) {
    throw invalid(`maxSectors must be an integer in [1, ${MAX_SECTOR_LIMIT}]`);
  }
  return sectors;
}

function resolveNeighborLimit(
  requested: number | undefined,
  cityCount: number,
): number {
  const maxLimit = Math.max(0, Math.min(cityCount - 1, MAX_NEIGHBOR_LIMIT));
  if (requested === undefined) return maxLimit;
  if (!Number.isInteger(requested) || requested < 0) {
    throw invalid("neighborLimit must be a non-negative integer");
  }
  return Math.min(requested, maxLimit);
}

/**
 * Computes cone length and the compact spiral KNN base pool.
 * @param input - City NED->ECEF matrices and optional sector/neighbor limits.
 * @returns Global cone length in meters and fixed-stride base neighbor pool.
 */
export function computeConeLengthKnnBase(
  input: ConeLengthKnnBaseInput,
): ConeLengthKnnBaseResult {
  const maxSectors = validateSectorCount(input.maxSectors);
  const {
    count: cityCount,
    earthRadius,
    units,
    norths,
    easts,
  } = readMatrixCities(input.cityNedToEcef);
  const neighborLimit = resolveNeighborLimit(input.neighborLimit, cityCount);
  const candidateCount = Math.max(0, cityCount - 1);
  const boundedSectors =
    neighborLimit > 0 && maxSectors * neighborLimit < candidateCount;
  const counts = new Uint32Array(cityCount);
  const totalSlots = cityCount * neighborLimit;
  const destinationCityIndex = new Uint32Array(totalSlots);
  const distanceRadians = new Float64Array(totalSlots);
  const azimuthRadians = new Float64Array(totalSlots);
  const azimuthBits = new Uint32Array(totalSlots);
  const sectorIndices = new Uint16Array(totalSlots);
  let maxPairDistanceRadians = 0;

  for (let originIndex = 0; originIndex < cityCount; originIndex += 1) {
    const origin3 = originIndex * 3;
    const ux = units[origin3] as number;
    const uy = units[origin3 + 1] as number;
    const uz = units[origin3 + 2] as number;
    const nx = norths[origin3] as number;
    const ny = norths[origin3 + 1] as number;
    const nz = norths[origin3 + 2] as number;
    const ex = easts[origin3] as number;
    const ey = easts[origin3 + 1] as number;
    const ez = easts[origin3 + 2] as number;
    const sectors: Candidate[][] = Array.from({ length: maxSectors }, () => []);
    for (
      let destinationIndex = 0;
      destinationIndex < cityCount;
      destinationIndex += 1
    ) {
      if (destinationIndex === originIndex) continue;
      const dest3 = destinationIndex * 3;
      const vx = units[dest3] as number;
      const vy = units[dest3 + 1] as number;
      const vz = units[dest3 + 2] as number;
      const dot = clamp(ux * vx + uy * vy + uz * vz, -1, 1);
      const distance = Math.acos(dot);
      if (distance > maxPairDistanceRadians) {
        maxPairDistanceRadians = distance;
      }
      if (neighborLimit === 0) continue;
      const tx = vx - dot * ux;
      const ty = vy - dot * uy;
      const tz = vz - dot * uz;
      const northComp = nx * tx + ny * ty + nz * tz;
      const eastComp = ex * tx + ey * ty + ez * tz;
      let azimuth = Math.atan2(eastComp, northComp);
      if (azimuth < 0) azimuth += TWO_PI;
      // Azimuth is already in [0, 2*pi); inline the uint32 quantization.
      const scaledBits = Math.floor((azimuth / TWO_PI) * UINT32_RANGE);
      const bits = scaledBits > UINT32_MAX ? UINT32_MAX : scaledBits;
      const sector = Math.min(
        maxSectors - 1,
        Math.floor((azimuth * maxSectors) / TWO_PI),
      );
      const candidate: Candidate = {
        destination: destinationIndex,
        distance,
        azimuth,
        azimuthBits: bits,
      };
      const bucket = sectors[sector] as Candidate[];
      if (boundedSectors) {
        addCandidate(bucket, neighborLimit, candidate);
      } else {
        bucket.push(candidate);
      }
    }
    for (const sector of sectors) {
      sector.sort(compareCandidates);
    }
    const base = originIndex * neighborLimit;
    let slot = 0;
    let depth = 0;
    while (slot < neighborLimit) {
      let addedAtDepth = false;
      for (
        let sector = 0;
        sector < maxSectors && slot < neighborLimit;
        sector += 1
      ) {
        const candidate = (sectors[sector] as Candidate[])[depth];
        if (candidate === undefined) continue;
        const offset = base + slot;
        destinationCityIndex[offset] = candidate.destination;
        distanceRadians[offset] = candidate.distance;
        azimuthRadians[offset] = candidate.azimuth;
        azimuthBits[offset] = candidate.azimuthBits;
        sectorIndices[offset] = sector;
        slot += 1;
        addedAtDepth = true;
      }
      if (!addedAtDepth) break;
      depth += 1;
    }
    counts[originIndex] = slot;
  }

  const coneLengthMeters =
    earthRadius * Math.min(MAX_PAIR_DISTANCE_RATIO, 2 * maxPairDistanceRadians);
  return {
    coneLengthMeters,
    knnBasePool: {
      cityCount,
      maxSectors,
      neighborLimit,
      counts,
      destinationCityIndex,
      distanceRadians,
      azimuthRadians,
      azimuthBits,
      sectorIndices,
    },
  };
}

/** Manifest for `cone-length-knn-base` (REQ-GEN-008). */
export const coneLengthKnnBaseManifest: GeneratorManifest = {
  id: "cone-length-knn-base",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/knn-base.ts",
  inputs: [
    RESOURCES.cityNedToEcef,
    RESOURCES.maxSectors,
    RESOURCES.neighborLimit,
  ],
  outputs: [RESOURCES.coneLengthMeters, RESOURCES.knnBasePool],
  dependencies: ["static-city-matrices"],
  bindings: [
    {
      name: "cityNedToEcef",
      access: "read",
      format: "f64x16",
      location: "cpu",
    },
    { name: "maxSectors", access: "read", format: "i32", location: "cpu" },
    { name: "neighborLimit", access: "read", format: "i32", location: "cpu" },
    {
      name: "coneLengthMeters",
      access: "write",
      format: "f64",
      location: "cpu",
    },
    { name: "knnBasePool", access: "write", format: "struct", location: "cpu" },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "radians,meters",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: [
      "distanceRadians",
      "azimuthBits",
      "destinationCityIndex",
      "sector-order",
      "spiral-depth",
    ],
  },
  triggers: ["dataset.source", "knn.maxSectors", "knn.neighborLimit"],
  validation: [
    "exhaustive-pair-scan",
    "exact-tie-break",
    "compact-pool",
    "finite-cone-length",
  ],
  debug: {
    readback: true,
    timingLabels: ["cone-length-knn-base"],
    metrics: ["cityCount", "neighborLimit", "coneLengthMeters"],
  },
};
