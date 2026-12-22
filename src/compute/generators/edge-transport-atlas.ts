/**
 * L10 generator `edge-transport-atlas` (REQ-GEN-011).
 * Builds a compact deterministic edge atlas sorted by
 * `(originCityIndex, destinationCityIndex, denseModeIndex, sourceOrder)`.
 * Precomputes destination, mode, canonical `azimuthBits` (uint32), azimuth and
 * theta (radians), packed years (low 16 begin, high 16 end), pair table index,
 * and per-origin ranges (`offsets` + `counts`). Invalid references or year
 * bounds are rejected, never silently dropped.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import type {
  PreparedModes,
  PreparedNetwork,
} from "../../core/data/prepared-data";
import { readMatrixCities } from "../matrix-cities";
import { RESOURCES } from "../resources";
import { azimuthBitsFromRadians } from "./knn-base";

const TWO_PI = Math.PI * 2;
const YEAR_MAX = 0xffff;

/** Compact dataset-invariant edge records sorted and grouped by origin. */
export interface EdgeAtlasStatic {
  readonly totalEdges: number;
  readonly cityCount: number;
  readonly destinationCityIndex: Uint32Array;
  /** Dense mode index per edge. */
  readonly modeIndex: Uint16Array;
  /** Canonical unsigned 32-bit azimuth quantization. */
  readonly azimuthBits: Uint32Array;
  readonly azimuthRadians: Float64Array;
  readonly thetaRadians: Float64Array;
  /** Packed years: low 16 bits `yearBegin`, high 16 bits `yearEnd`. */
  readonly yearsPacked: Uint32Array;
  /** Pair table index `originCityIndex * cityCount + destinationCityIndex`. */
  readonly edgePairIndexes: Uint32Array;
}

/** Per-origin ranges into the sorted atlas arrays. */
export interface EdgeRangesByCity {
  readonly cityCount: number;
  readonly offsets: Uint32Array;
  readonly counts: Uint32Array;
}

/** Input contract for `edge-transport-atlas`. */
export interface EdgeTransportAtlasInput {
  readonly networkEdges: PreparedNetwork;
  readonly modeTable: PreparedModes;
  readonly cityNedToEcef: Float64Array;
}

/** Output of `edge-transport-atlas`. */
export interface EdgeTransportAtlasResult {
  readonly edgeAtlasStatic: EdgeAtlasStatic;
  readonly edgeRangesByCity: EdgeRangesByCity;
}

interface AtlasEntry {
  readonly origin: number;
  readonly destination: number;
  readonly mode: number;
  readonly azimuth: number;
  readonly theta: number;
  readonly azimuthBits: number;
  readonly yearsPacked: number;
  readonly pairIndex: number;
  readonly order: number;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

function clamp(value: number, minValue: number, maxValue: number): number {
  return Math.min(maxValue, Math.max(minValue, value));
}

/**
 * Packs year bounds into a uint32 (low 16 bits begin, high 16 bits end).
 * @param yearBegin - Begin year in `[0, 65535]`.
 * @param yearEnd - End year in `[0, 65535]`.
 * @returns Packed unsigned 32-bit value.
 */
export function packYears(yearBegin: number, yearEnd: number): number {
  return ((yearEnd & YEAR_MAX) << 16) | (yearBegin & YEAR_MAX);
}

/** Reads the begin year from a packed years value. */
export function unpackYearBegin(yearsPacked: number): number {
  return yearsPacked & YEAR_MAX;
}

/** Reads the end year from a packed years value. */
export function unpackYearEnd(yearsPacked: number): number {
  return (yearsPacked >>> 16) & YEAR_MAX;
}

function validateNetwork(
  network: PreparedNetwork,
  cityCount: number,
  modeCount: number,
): void {
  const { count } = network;
  if (!Number.isInteger(count) || count < 0) {
    throw invalid("networkEdges.count must be a non-negative integer");
  }
  if (
    network.cityOriIndex.length !== count ||
    network.cityDesIndex.length !== count ||
    network.modeIndex.length !== count ||
    network.eYearBegin.length !== count ||
    network.eYearEnd.length !== count
  ) {
    throw invalid("networkEdges arrays must match networkEdges.count");
  }
  for (let edge = 0; edge < count; edge += 1) {
    const origin = network.cityOriIndex[edge] as number;
    const destination = network.cityDesIndex[edge] as number;
    const mode = network.modeIndex[edge] as number;
    const begin = network.eYearBegin[edge] as number;
    const end = network.eYearEnd[edge] as number;
    if (
      !Number.isInteger(origin) ||
      !Number.isInteger(destination) ||
      origin < 0 ||
      destination < 0 ||
      origin >= cityCount ||
      destination >= cityCount
    ) {
      throw invalid(`Invalid city reference on network edge ${edge}`);
    }
    if (!Number.isInteger(mode) || mode < 0 || mode >= modeCount) {
      throw invalid(`Invalid mode reference on network edge ${edge}`);
    }
    if (
      !Number.isInteger(begin) ||
      !Number.isInteger(end) ||
      begin < 0 ||
      end > YEAR_MAX ||
      begin > end
    ) {
      throw invalid(`Invalid year bounds on network edge ${edge}`);
    }
  }
}

function validateModes(modeTable: PreparedModes): void {
  const { count } = modeTable;
  if (
    !Number.isInteger(count) ||
    count < 0 ||
    count > 65_536 ||
    modeTable.code.length !== count ||
    modeTable.names.length !== count ||
    modeTable.terrestrial.length !== count
  ) {
    throw invalid("Invalid modeTable shape");
  }
}

function pairMetrics(
  origin: number,
  destination: number,
  units: Float64Array,
  norths: Float64Array,
  easts: Float64Array,
): {
  readonly theta: number;
  readonly azimuth: number;
  readonly azimuthBits: number;
} {
  const o = origin * 3;
  const d = destination * 3;
  const ux = units[o] as number;
  const uy = units[o + 1] as number;
  const uz = units[o + 2] as number;
  const vx = units[d] as number;
  const vy = units[d + 1] as number;
  const vz = units[d + 2] as number;
  const dot = clamp(ux * vx + uy * vy + uz * vz, -1, 1);
  const theta = Math.acos(dot);
  const tx = vx - dot * ux;
  const ty = vy - dot * uy;
  const tz = vz - dot * uz;
  const nx = norths[o] as number;
  const ny = norths[o + 1] as number;
  const nz = norths[o + 2] as number;
  const ex = easts[o] as number;
  const ey = easts[o + 1] as number;
  const ez = easts[o + 2] as number;
  const northComp = nx * tx + ny * ty + nz * tz;
  const eastComp = ex * tx + ey * ty + ez * tz;
  let azimuth = Math.atan2(eastComp, northComp);
  if (azimuth < 0) azimuth += TWO_PI;
  return { theta, azimuth, azimuthBits: azimuthBitsFromRadians(azimuth) };
}

/**
 * Builds the compact static edge atlas and per-origin ranges.
 * @param input - Prepared network, mode table, and city NED->ECEF matrices.
 * @returns Deterministic sorted atlas records and city ranges.
 */
export function computeEdgeTransportAtlas(
  input: EdgeTransportAtlasInput,
): EdgeTransportAtlasResult {
  const {
    count: cityCount,
    units,
    norths,
    easts,
  } = readMatrixCities(input.cityNedToEcef);
  validateModes(input.modeTable);
  validateNetwork(input.networkEdges, cityCount, input.modeTable.count);
  const network = input.networkEdges;
  const entries: AtlasEntry[] = [];
  for (let edge = 0; edge < network.count; edge += 1) {
    const origin = network.cityOriIndex[edge] as number;
    const destination = network.cityDesIndex[edge] as number;
    const mode = network.modeIndex[edge] as number;
    const metrics = pairMetrics(origin, destination, units, norths, easts);
    entries.push({
      origin,
      destination,
      mode,
      azimuth: metrics.azimuth,
      theta: metrics.theta,
      azimuthBits: metrics.azimuthBits,
      yearsPacked: packYears(
        network.eYearBegin[edge] as number,
        network.eYearEnd[edge] as number,
      ),
      pairIndex: origin * cityCount + destination,
      order: edge,
    });
  }
  entries.sort(
    (left, right) =>
      left.origin - right.origin ||
      left.destination - right.destination ||
      left.mode - right.mode ||
      left.order - right.order,
  );
  const totalEdges = entries.length;
  const destinationCityIndex = new Uint32Array(totalEdges);
  const modeIndex = new Uint16Array(totalEdges);
  const azimuthBits = new Uint32Array(totalEdges);
  const azimuthRadians = new Float64Array(totalEdges);
  const thetaRadians = new Float64Array(totalEdges);
  const yearsPacked = new Uint32Array(totalEdges);
  const edgePairIndexes = new Uint32Array(totalEdges);
  entries.forEach((entry, index) => {
    destinationCityIndex[index] = entry.destination;
    modeIndex[index] = entry.mode;
    azimuthBits[index] = entry.azimuthBits;
    azimuthRadians[index] = entry.azimuth;
    thetaRadians[index] = entry.theta;
    yearsPacked[index] = entry.yearsPacked;
    edgePairIndexes[index] = entry.pairIndex;
  });
  const offsets = new Uint32Array(cityCount);
  const counts = new Uint32Array(cityCount);
  let cursor = 0;
  for (let city = 0; city < cityCount; city += 1) {
    offsets[city] = cursor;
    while (
      cursor < totalEdges &&
      (entries[cursor] as AtlasEntry).origin === city
    ) {
      cursor += 1;
    }
    counts[city] = cursor - (offsets[city] as number);
  }
  return {
    edgeAtlasStatic: {
      totalEdges,
      cityCount,
      destinationCityIndex,
      modeIndex,
      azimuthBits,
      azimuthRadians,
      thetaRadians,
      yearsPacked,
      edgePairIndexes,
    },
    edgeRangesByCity: { cityCount, offsets, counts },
  };
}

/** Manifest for `edge-transport-atlas` (REQ-GEN-011). */
export const edgeTransportAtlasManifest: GeneratorManifest = {
  id: "edge-transport-atlas",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/edge-transport-atlas.ts",
  inputs: [
    RESOURCES.networkEdges,
    RESOURCES.modeTable,
    RESOURCES.cityNedToEcef,
  ],
  outputs: [RESOURCES.edgeAtlasStatic, RESOURCES.edgeRangesByCity],
  dependencies: ["static-city-matrices"],
  bindings: [
    { name: "networkEdges", access: "read", format: "struct", location: "cpu" },
    { name: "modeTable", access: "read", format: "struct", location: "cpu" },
    {
      name: "cityNedToEcef",
      access: "read",
      format: "f64x16",
      location: "cpu",
    },
    {
      name: "edgeAtlasStatic",
      access: "write",
      format: "struct",
      location: "cpu",
    },
    {
      name: "edgeRangesByCity",
      access: "write",
      format: "struct",
      location: "cpu",
    },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "radians,packed-years",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: [
      "originCityIndex",
      "destinationCityIndex",
      "modeIndex",
      "sourceOrder",
    ],
  },
  triggers: ["dataset.source", "networkEdges", "cityNedToEcef"],
  validation: [
    "valid-edge-refs",
    "normalized-year-bounds",
    "sorted-origin-ranges",
  ],
  debug: {
    readback: true,
    timingLabels: ["edge-transport-atlas"],
    metrics: ["totalEdges", "cityCount"],
  },
};
