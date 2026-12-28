/**
 * @module src/core/data/preparation
 * Normalizes a validated dataset into deterministic, compact SoA typed arrays
 * (`preparedData`), computes yearly speed interpolation/extrapolation, and
 * releases raw CSV text unless debug retention is explicitly enabled.
 */

import type { CsvDiagnostic, CsvSourceInput } from "../../contracts/index.js";
import type { ValidatedDataset } from "./validation.js";

/** Inclusive year span across speed samples and network edges. */
export interface DatasetYearSpan {
  readonly firstYear: number;
  readonly lastYear: number;
  readonly yearCount: number;
}

/** Speed sample pair for `createSpeedInterpolator`. */
export interface SpeedSample {
  readonly year: number;
  readonly speedKph: number;
}

/** Options controlling raw CSV text release (`REQ-DATA-011`). */
export interface PrepareDatasetOptions {
  readonly rawCsvInputs?: readonly CsvSourceInput[];
  readonly retainRawCsvForDebug?: boolean;
}

/**
 * Deterministic, compact SoA prepared dataset (`REQ-DATA-006`).
 */
export interface PreparedDataset {
  readonly cityCodes: Int32Array;
  readonly cityNames: readonly string[];
  readonly cityLonLatRadians: Float32Array;
  readonly cityIndexByCode: ReadonlyMap<number, number>;
  readonly modeCodes: Int32Array;
  readonly modeNames: readonly string[];
  readonly modeTerrestrialFlags: Uint8Array;
  readonly modeDenseIndexByCode: ReadonlyMap<number, number>;
  readonly roadDenseIndex: number;
  readonly yearSpan: DatasetYearSpan;
  readonly modeSpeedSeries: ReadonlyMap<number, readonly SpeedSample[]>;
  readonly edgeOriginIndexes: Uint32Array;
  readonly edgeDestIndexes: Uint32Array;
  readonly edgeModeDenseIndexes: Uint8Array;
  readonly edgeYearBegins: Int32Array;
  readonly edgeYearEnds: Int32Array;
  readonly retainedRawCsvBytes: number;
  readonly retainedRawCsvInputs?: readonly CsvSourceInput[];
  readonly validationWarnings?: readonly CsvDiagnostic[];
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts a speed in km/h to SI meters per second.
 *
 * @param speedKph - Speed in km/h.
 * @returns Speed in m/s.
 */
export function kphToMps(speedKph: number): number {
  return (speedKph * 1000) / 3600;
}

/**
 * Builds a yearly speed evaluator implementing the historical equation (`REQ-DATA-007`):
 * - 1 sample: constant speed;
 * - `y < y_0`: constant hold at first sample;
 * - `y_i <= y <= y_{i+1}`: linear interpolation;
 * - `y > y_{n-1}`: linear extrapolation from the last two samples.
 *
 * @param samples - Speed samples for one transport mode.
 * @returns Function mapping integer year to speed in km/h.
 */
export function createSpeedInterpolator(
  samples: readonly SpeedSample[],
): (year: number) => number {
  const sorted = [...samples].sort((a, b) => a.year - b.year);
  const n = sorted.length;

  return (year: number): number => {
    if (n === 0) {
      return 0;
    }
    if (n === 1 || year <= sorted[0].year) {
      return sorted[0].speedKph;
    }
    if (year >= sorted[n - 1].year) {
      const prev = sorted[n - 2];
      const last = sorted[n - 1];
      const dy = last.year - prev.year;
      if (dy === 0) {
        return last.speedKph;
      }
      return (
        prev.speedKph +
        ((year - prev.year) / dy) * (last.speedKph - prev.speedKph)
      );
    }

    let lo = 0;
    let hi = n - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (sorted[mid].year <= year && year <= sorted[mid + 1].year) {
        const a = sorted[mid];
        const b = sorted[mid + 1];
        const ratio = (year - a.year) / (b.year - a.year);
        return a.speedKph + ratio * (b.speedKph - a.speedKph);
      }
      if (year < sorted[mid].year) {
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return sorted[n - 1].speedKph;
  };
}

function measureRawCsvBytes(inputs: readonly CsvSourceInput[]): number {
  const encoder = new TextEncoder();
  let total = 0;
  for (const item of inputs) {
    total +=
      typeof item.content === "string"
        ? encoder.encode(item.content).byteLength
        : item.content.byteLength;
  }
  return total;
}

/**
 * Normalizes a validated dataset into deterministic compact typed arrays.
 *
 * @param validated - Output of `validateDataset`.
 * @param options - Raw CSV retention options.
 * @returns Normalized `PreparedDataset`.
 */
export function prepareDataset(
  validated: ValidatedDataset,
  options: PrepareDatasetOptions = {},
): PreparedDataset {
  const sortedCities = [...validated.cities].sort(
    (a, b) => a.cityCode - b.cityCode,
  );
  const cityCount = sortedCities.length;
  const cityCodes = new Int32Array(cityCount);
  const cityNames: string[] = new Array(cityCount);
  const cityLonLatRadians = new Float32Array(cityCount * 2);
  const cityIndexByCode = new Map<number, number>();

  for (let i = 0; i < cityCount; i += 1) {
    const c = sortedCities[i];
    cityCodes[i] = c.cityCode;
    cityNames[i] = c.cityName;
    cityLonLatRadians[i * 2] = c.longitudeDeg * DEG_TO_RAD;
    cityLonLatRadians[i * 2 + 1] = c.latitudeDeg * DEG_TO_RAD;
    cityIndexByCode.set(c.cityCode, i);
  }

  const sortedModes = [...validated.modes].sort((a, b) => a.code - b.code);
  const modeCount = sortedModes.length;
  const modeCodes = new Int32Array(modeCount);
  const modeNames: string[] = new Array(modeCount);
  const modeTerrestrialFlags = new Uint8Array(modeCount);
  const modeDenseIndexByCode = new Map<number, number>();
  let roadDenseIndex = 0;

  for (let i = 0; i < modeCount; i += 1) {
    const m = sortedModes[i];
    modeCodes[i] = m.code;
    modeNames[i] = m.name;
    modeTerrestrialFlags[i] = m.terrestrial ? 1 : 0;
    modeDenseIndexByCode.set(m.code, i);
    if (m.code === validated.roadModeCode) {
      roadDenseIndex = i;
    }
  }

  let firstYear = Number.POSITIVE_INFINITY;
  let lastYear = Number.NEGATIVE_INFINITY;
  let firstAnyYear = Number.POSITIVE_INFINITY;
  let lastAnyYear = Number.NEGATIVE_INFINITY;
  const modeSpeedSeries = new Map<number, SpeedSample[]>();

  for (const s of validated.speeds) {
    firstAnyYear = Math.min(firstAnyYear, s.year);
    lastAnyYear = Math.max(lastAnyYear, s.year);
    if (s.year > 0) {
      firstYear = Math.min(firstYear, s.year);
      lastYear = Math.max(lastYear, s.year);
    }
    const denseMode = modeDenseIndexByCode.get(s.transportModeCode) as number;
    let list = modeSpeedSeries.get(denseMode);
    if (!list) {
      list = [];
      modeSpeedSeries.set(denseMode, list);
    }
    list.push({ year: s.year, speedKph: s.speedKph });
  }
  for (const list of modeSpeedSeries.values()) {
    list.sort((a, b) => a.year - b.year);
  }

  for (const e of validated.edges) {
    firstAnyYear = Math.min(firstAnyYear, e.eYearBegin);
    lastAnyYear = Math.max(lastAnyYear, e.eYearBegin);
    if (e.eYearBegin > 0) {
      firstYear = Math.min(firstYear, e.eYearBegin);
      lastYear = Math.max(lastYear, e.eYearBegin);
    }
    if (e.eYearEnd !== null) {
      lastAnyYear = Math.max(lastAnyYear, e.eYearEnd);
      if (e.eYearEnd > 0) {
        lastYear = Math.max(lastYear, e.eYearEnd);
      }
    }
  }

  if (!Number.isFinite(firstYear)) {
    firstYear = Number.isFinite(firstAnyYear) ? firstAnyYear : 0;
    lastYear = Number.isFinite(lastAnyYear) ? lastAnyYear : 0;
  }

  const edgeCount = validated.edges.length;
  const edgeOriginIndexes = new Uint32Array(edgeCount);
  const edgeDestIndexes = new Uint32Array(edgeCount);
  const edgeModeDenseIndexes = new Uint8Array(edgeCount);
  const edgeYearBegins = new Int32Array(edgeCount);
  const edgeYearEnds = new Int32Array(edgeCount);

  for (let i = 0; i < edgeCount; i += 1) {
    const e = validated.edges[i];
    edgeOriginIndexes[i] = cityIndexByCode.get(e.cityCodeOri) as number;
    edgeDestIndexes[i] = cityIndexByCode.get(e.cityCodeDes) as number;
    edgeModeDenseIndexes[i] = modeDenseIndexByCode.get(
      e.transportModeCode,
    ) as number;
    edgeYearBegins[i] = e.eYearBegin;
    edgeYearEnds[i] = e.eYearEnd ?? lastYear;
  }

  const retainDebug = Boolean(options.retainRawCsvForDebug);
  const retainedRawCsvBytes =
    retainDebug && options.rawCsvInputs
      ? measureRawCsvBytes(options.rawCsvInputs)
      : 0;

  return {
    cityCodes,
    cityNames,
    cityLonLatRadians,
    cityIndexByCode,
    modeCodes,
    modeNames,
    modeTerrestrialFlags,
    modeDenseIndexByCode,
    roadDenseIndex,
    yearSpan: {
      firstYear,
      lastYear,
      yearCount: lastYear - firstYear + 1,
    },
    modeSpeedSeries,
    edgeOriginIndexes,
    edgeDestIndexes,
    edgeModeDenseIndexes,
    edgeYearBegins,
    edgeYearEnds,
    retainedRawCsvBytes,
    ...(validated.warnings && validated.warnings.length > 0
      ? { validationWarnings: validated.warnings }
      : {}),
    ...(retainDebug && options.rawCsvInputs
      ? { retainedRawCsvInputs: options.rawCsvInputs }
      : {}),
  };
}
