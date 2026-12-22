/**
 * Historical yearly speed equation.
 * Compiles known `(year, speedMps)` points into ascending typed arrays and
 * evaluates any year with linear interpolation, first-value hold before the
 * first point, last-two-point extrapolation after the last point, and a
 * constant value for single-point series.
 */
import { DataError } from "./errors";

/** One known yearly speed sample in m/s. */
export interface SpeedPoint {
  readonly year: number;
  readonly speedMps: number;
}

/** Compact ascending speed series (years in calendar years, speeds in m/s). */
export interface SpeedSeries {
  readonly years: Int32Array;
  readonly speedMps: Float64Array;
}

function invalid(message: string, source?: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true, source });
}

/**
 * Builds a deterministic ascending series from unsorted speed samples.
 * @param points - Known samples; duplicate years are rejected explicitly.
 * @returns Compact typed-array series sorted by year ascending.
 */
export function createSpeedSeries(points: readonly SpeedPoint[]): SpeedSeries {
  const sorted = [...points].sort((a, b) => a.year - b.year);
  const years = new Int32Array(sorted.length);
  const speedMps = new Float64Array(sorted.length);
  for (let i = 0; i < sorted.length; i += 1) {
    const point = sorted[i];
    if (!point) continue;
    if (!Number.isFinite(point.speedMps)) {
      throw invalid(`Non-finite speed for year ${point.year}`);
    }
    if (i > 0 && point.year === sorted[i - 1]?.year) {
      throw invalid(`Duplicate speed year ${point.year}`);
    }
    years[i] = point.year;
    speedMps[i] = point.speedMps;
  }
  return { years, speedMps };
}

/**
 * Evaluates the yearly speed series for one year.
 * @param series - Series built by `createSpeedSeries` (empty series rejects).
 * @param year - Calendar year to evaluate (may be before/after known points).
 * @returns Speed in m/s; linear inside the range, extrapolated after the last two points.
 */
export function evaluateSpeedAtYear(series: SpeedSeries, year: number): number {
  const count = series.years.length;
  if (count === 0) {
    throw invalid("Cannot evaluate a speed series with no speed points");
  }
  const firstYear = series.years[0] as number;
  const lastYear = series.years[count - 1] as number;
  if (year <= firstYear) return series.speedMps[0] as number;
  if (year >= lastYear) {
    if (count === 1) return series.speedMps[0] as number;
    const y0 = series.years[count - 2] as number;
    const y1 = lastYear;
    const v0 = series.speedMps[count - 2] as number;
    const v1 = series.speedMps[count - 1] as number;
    return v1 + ((year - y1) * (v1 - v0)) / (y1 - y0);
  }
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((series.years[mid] as number) <= year) lo = mid;
    else hi = mid;
  }
  const y0 = series.years[lo] as number;
  const y1 = series.years[hi] as number;
  const v0 = series.speedMps[lo] as number;
  const v1 = series.speedMps[hi] as number;
  return v0 + ((year - y0) / (y1 - y0)) * (v1 - v0);
}
