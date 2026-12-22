/**
 * L10 generator `speed-alpha-table` (REQ-GEN-010).
 * Evaluates yearly mode speeds from prepared speed series over a year span,
 * clamps terrestrial modes slower than Road to the Road speed, computes
 * `vmaxMps`, mode alphas `atan(sqrt((Vmax/V)^2 - 1))`, road alpha, and
 * terrestrial minimum alpha. Inactive modes use `INACTIVE_ALPHA` (`-1`) in
 * `modeAlpha` and `0` in `modeSpeedMps`. Tables are year-major:
 * `yearIndex * modeCount + modeIndex`.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import type {
  PreparedData,
  PreparedModes,
} from "../../core/data/prepared-data";
import {
  evaluateSpeedAtYear,
  type SpeedSeries,
} from "../../core/data/speed-equation";
import { RESOURCES } from "../resources";

/** Sentinel alpha for inactive modes (negative, outside valid `[0, pi/2]`). */
export const INACTIVE_ALPHA = -1;

/** Inclusive calendar year range to evaluate. */
export interface YearSpan {
  readonly begin: number;
  readonly end: number;
}

/** Dataset-wide annual globals aligned by year index. */
export interface AnnualGlobals {
  readonly beginYear: number;
  readonly endYear: number;
  readonly yearCount: number;
  readonly modeCount: number;
  /** Dense mode index of `Road`, or `-1` when absent. */
  readonly roadModeIndex: number;
  /** Maximum modeled speed per year (m/s). */
  readonly vmaxMps: Float64Array;
  /** Road alpha per year (radians; `pi/2` when Road is inactive/absent). */
  readonly roadAlpha: Float64Array;
  /** Minimum alpha among active terrestrial modes (radians; `pi/2` fallback). */
  readonly terrestrialMinAlpha: Float64Array;
  /** Number of terrestrial modes clamped to Road speed per year. */
  readonly clampedCounts: Uint32Array;
}

/** Input contract for `speed-alpha-table`. */
export interface SpeedAlphaTableInput {
  readonly modeTable: PreparedModes;
  /** One speed series per dense mode index (m/s). */
  readonly speedSeries: readonly SpeedSeries[];
  readonly yearSpan: YearSpan;
}

/** Output of `speed-alpha-table`. */
export interface SpeedAlphaTableResult {
  readonly annualGlobals: AnnualGlobals;
  /** Year-major speeds `Float64Array` of length `yearCount * modeCount`. */
  readonly modeSpeedMps: Float64Array;
  /** Year-major alphas/sentinels `Float64Array` of length `yearCount * modeCount`. */
  readonly modeAlpha: Float64Array;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

function validateModes(modeTable: PreparedModes): void {
  const { count, code, names, terrestrial } = modeTable;
  if (!Number.isInteger(count) || count < 0) {
    throw invalid("modeTable.count must be a non-negative integer");
  }
  if (
    code.length !== count ||
    names.length !== count ||
    terrestrial.length !== count
  ) {
    throw invalid("modeTable arrays must match modeTable.count");
  }
}

function validateSeries(
  speedSeries: readonly SpeedSeries[],
  modeCount: number,
): void {
  if (speedSeries.length !== modeCount) {
    throw invalid("speedSeries length must match modeTable.count");
  }
  for (const series of speedSeries) {
    const { years, speedMps } = series;
    if (years.length !== speedMps.length) {
      throw invalid("speedSeries years and speedMps lengths must match");
    }
    let previousYear: number | undefined;
    for (let i = 0; i < years.length; i += 1) {
      const year = years[i] as number;
      const speed = speedMps[i] as number;
      if (previousYear !== undefined && year <= previousYear) {
        throw invalid("speedSeries years must be strictly ascending");
      }
      if (!Number.isFinite(speed) || speed <= 0) {
        throw invalid("speedSeries speeds must be finite and positive");
      }
      previousYear = year;
    }
  }
}

function validateYearSpan(yearSpan: YearSpan): void {
  const { begin, end } = yearSpan;
  if (!Number.isInteger(begin) || !Number.isInteger(end) || begin > end) {
    throw invalid("yearSpan must be integers with begin <= end");
  }
}

/**
 * Derives a deterministic inclusive year span from prepared data.
 * Uses speed-series bounds, network edge bounds, and `prepared.lastYear`.
 * @param prepared - Prepared dataset.
 * @returns Inclusive begin/end calendar years.
 */
export function yearSpanFromPrepared(prepared: PreparedData): YearSpan {
  let begin = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const series of prepared.speeds.pointsByMode) {
    const count = series.years.length;
    if (count === 0) continue;
    begin = Math.min(begin, series.years[0] as number);
    end = Math.max(end, series.years[count - 1] as number);
  }
  for (let edge = 0; edge < prepared.network.count; edge += 1) {
    begin = Math.min(begin, prepared.network.eYearBegin[edge] as number);
    end = Math.max(end, prepared.network.eYearEnd[edge] as number);
  }
  if (!Number.isFinite(begin)) begin = prepared.lastYear;
  end = Math.max(end, prepared.lastYear);
  return { begin, end };
}

/**
 * Computes yearly mode speeds, Vmax, and alpha tables.
 * @param input - Mode table, per-mode speed series, and inclusive year span.
 * @returns Annual globals plus year-major speed and alpha arrays.
 */
export function computeSpeedAlphaTable(
  input: SpeedAlphaTableInput,
): SpeedAlphaTableResult {
  validateYearSpan(input.yearSpan);
  validateModes(input.modeTable);
  validateSeries(input.speedSeries, input.modeTable.count);
  const { begin: beginYear, end: endYear } = input.yearSpan;
  const yearCount = endYear - beginYear + 1;
  const modeCount = input.modeTable.count;
  const { names, terrestrial } = input.modeTable;
  const total = yearCount * modeCount;
  const modeSpeedMps = new Float64Array(total);
  const modeAlpha = new Float64Array(total).fill(INACTIVE_ALPHA);
  const vmaxMps = new Float64Array(yearCount);
  const roadAlpha = new Float64Array(yearCount);
  const terrestrialMinAlpha = new Float64Array(yearCount);
  const clampedCounts = new Uint32Array(yearCount);
  const roadModeIndex = names.findIndex(
    (name) => name.toLowerCase() === "road",
  );
  const speeds = new Float64Array(modeCount);

  for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
    const year = beginYear + yearIndex;
    const base = yearIndex * modeCount;
    speeds.fill(0);
    for (let mode = 0; mode < modeCount; mode += 1) {
      const series = input.speedSeries[mode] as SpeedSeries;
      if (series.years.length === 0) continue;
      const speed = evaluateSpeedAtYear(series, year);
      if (!Number.isFinite(speed) || speed <= 0) continue;
      speeds[mode] = speed;
      modeSpeedMps[base + mode] = speed;
    }
    const roadSpeed =
      roadModeIndex >= 0 ? (speeds[roadModeIndex] as number) : 0;
    if (roadModeIndex >= 0 && roadSpeed > 0) {
      for (let mode = 0; mode < modeCount; mode += 1) {
        if (mode === roadModeIndex || terrestrial[mode] !== 1) continue;
        const speed = speeds[mode] as number;
        if (speed > 0 && speed < roadSpeed) {
          speeds[mode] = roadSpeed;
          modeSpeedMps[base + mode] = roadSpeed;
          clampedCounts[yearIndex] = (clampedCounts[yearIndex] as number) + 1;
        }
      }
    }
    let vmax = 0;
    for (let mode = 0; mode < modeCount; mode += 1) {
      const speed = speeds[mode] as number;
      if (speed > vmax) vmax = speed;
    }
    vmaxMps[yearIndex] = vmax;
    let minTerrestrial = Math.PI / 2;
    for (let mode = 0; mode < modeCount; mode += 1) {
      const speed = speeds[mode] as number;
      if (speed <= 0 || vmax <= 0) continue;
      const ratio = vmax / speed;
      const alpha = Math.atan(Math.sqrt(Math.max(0, ratio * ratio - 1)));
      modeAlpha[base + mode] = alpha;
      if (terrestrial[mode] === 1 && alpha < minTerrestrial) {
        minTerrestrial = alpha;
      }
    }
    terrestrialMinAlpha[yearIndex] = minTerrestrial;
    roadAlpha[yearIndex] =
      roadModeIndex >= 0 && (speeds[roadModeIndex] as number) > 0
        ? (modeAlpha[base + roadModeIndex] as number)
        : Math.PI / 2;
  }

  return {
    annualGlobals: {
      beginYear,
      endYear,
      yearCount,
      modeCount,
      roadModeIndex,
      vmaxMps,
      roadAlpha,
      terrestrialMinAlpha,
      clampedCounts,
    },
    modeSpeedMps,
    modeAlpha,
  };
}

/** Manifest for `speed-alpha-table` (REQ-GEN-010). */
export const speedAlphaTableManifest: GeneratorManifest = {
  id: "speed-alpha-table",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/speed-alpha-table.ts",
  inputs: [RESOURCES.modeTable, RESOURCES.speedSeries, RESOURCES.yearSpan],
  outputs: [
    RESOURCES.annualGlobals,
    RESOURCES.modeSpeedMps,
    RESOURCES.modeAlpha,
  ],
  dependencies: [],
  bindings: [
    { name: "modeTable", access: "read", format: "struct", location: "cpu" },
    { name: "speedSeries", access: "read", format: "struct", location: "cpu" },
    { name: "yearSpan", access: "read", format: "struct", location: "cpu" },
    {
      name: "annualGlobals",
      access: "write",
      format: "struct",
      location: "cpu",
    },
    {
      name: "modeSpeedMps",
      access: "write",
      format: "f64[]",
      location: "cpu",
    },
    { name: "modeAlpha", access: "write", format: "f64[]", location: "cpu" },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "meters/second,radians",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: ["year-index", "mode-index"],
  },
  triggers: ["dataset.source", "yearSpan"],
  validation: ["alpha-finite-or-sentinel", "road-clamp", "year-major-tables"],
  debug: {
    readback: true,
    timingLabels: ["speed-alpha-table"],
    metrics: ["yearCount", "modeCount"],
  },
};
