/**
 * @module src/compute/generators/speed-alpha-table/generator
 * Computes yearly `annualGlobals`, `modeSpeedMps`, and `modeAlpha` tables
 * (`REQ-GEN-010`) using the canonical speed interpolator, road-floor clamping
 * for active terrestrial modes, and negative sentinel `-1` for inactive modes.
 */

import {
  createSpeedInterpolator,
  type SpeedSample,
} from "../../../core/data/preparation.js";

/** Mode descriptor for `computeSpeedAlphaTable`. */
export interface SpeedTableModeInput {
  readonly code: number;
  readonly terrestrial: boolean;
}

/** Speed series for one dense mode index. */
export interface SpeedTableSeriesInput {
  readonly modeDenseIndex: number;
  readonly points: readonly SpeedSample[];
}

/** Inclusive active year range for one dense mode index. */
export interface ModeActiveYearRange {
  readonly startYear: number;
  readonly endYear: number;
}

/** Input payload for `computeSpeedAlphaTable`. */
export interface SpeedAlphaTableInput {
  readonly firstYear: number;
  readonly lastYear: number;
  readonly roadModeDenseIndex: number;
  readonly modes: readonly SpeedTableModeInput[];
  readonly speedSeries: readonly SpeedTableSeriesInput[];
  readonly activeYearsByMode?: readonly ModeActiveYearRange[];
  readonly excludedModeDenseIndexes?: ReadonlySet<number> | readonly number[];
}

/** Diagnostic emitted when an active terrestrial mode is clamped up to `Vroad`. */
export interface RoadClampDiagnostic {
  readonly year: number;
  readonly modeCode: number;
  readonly originalSpeedMps: number;
  readonly clampedSpeedMps: number;
}

/** Output of `computeSpeedAlphaTable`. */
export interface SpeedAlphaTableResult {
  readonly firstYear: number;
  readonly lastYear: number;
  readonly yearCount: number;
  readonly modeCount: number;
  readonly annualGlobals: Float32Array;
  readonly modeSpeedMps: Float32Array;
  readonly modeAlpha: Float32Array;
  readonly roadClampDiagnostics: readonly RoadClampDiagnostic[];
}

const KPH_TO_MPS = 1 / 3.6;

/**
 * Computes annual global speeds (`[Vmax, Vroad, roadAlpha, 0]`), per-(year, mode)
 * speeds in m/s (`< 0` when inactive), and cone elevation angles `alpha` (`-1` when inactive).
 */
export function computeSpeedAlphaTable(
  input: SpeedAlphaTableInput,
): SpeedAlphaTableResult {
  const yearCount = Math.max(0, input.lastYear - input.firstYear + 1);
  const modeCount = input.modes.length;
  const annualGlobals = new Float32Array(yearCount * 4);
  const modeSpeedMps = new Float32Array(yearCount * modeCount);
  const modeAlpha = new Float32Array(yearCount * modeCount);
  const roadClampDiagnostics: RoadClampDiagnostic[] = [];

  const interpolators = new Array<(year: number) => number>(modeCount);
  for (let m = 0; m < modeCount; m += 1) {
    const series = input.speedSeries.find((s) => s.modeDenseIndex === m);
    interpolators[m] = createSpeedInterpolator(series?.points ?? []);
  }
  const excluded = new Set<number>(input.excludedModeDenseIndexes ?? []);

  for (let yi = 0; yi < yearCount; yi += 1) {
    const year = input.firstYear + yi;
    const rowOffset = yi * modeCount;

    const rawRoadKph = interpolators[input.roadModeDenseIndex]?.(year) ?? 0;
    const vRoad = Math.max(1e-6, rawRoadKph * KPH_TO_MPS);
    let vMax = vRoad;

    for (let m = 0; m < modeCount; m += 1) {
      const range = input.activeYearsByMode?.[m];
      const isExcluded = m !== input.roadModeDenseIndex && excluded.has(m);
      const isActive =
        !isExcluded &&
        (!range || (year >= range.startYear && year <= range.endYear));
      if (!isActive) {
        modeSpeedMps[rowOffset + m] = -1;
        modeAlpha[rowOffset + m] = -1;
        continue;
      }

      const rawMps = (interpolators[m]?.(year) ?? 0) * KPH_TO_MPS;
      let effectiveMps = rawMps;
      if (input.modes[m].terrestrial && effectiveMps < vRoad) {
        roadClampDiagnostics.push({
          year,
          modeCode: input.modes[m].code,
          originalSpeedMps: rawMps,
          clampedSpeedMps: vRoad,
        });
        effectiveMps = vRoad;
      }

      modeSpeedMps[rowOffset + m] = effectiveMps;
      if (effectiveMps > vMax) {
        vMax = effectiveMps;
      }
    }

    for (let m = 0; m < modeCount; m += 1) {
      const v = modeSpeedMps[rowOffset + m];
      if (v < 0) {
        continue;
      }
      const ratio = vMax / Math.max(1e-6, v);
      modeAlpha[rowOffset + m] = Math.atan(
        Math.sqrt(Math.max(0, ratio * ratio - 1)),
      );
    }

    const roadAlpha = modeAlpha[rowOffset + input.roadModeDenseIndex] ?? 0;
    const gBase = yi * 4;
    annualGlobals[gBase + 0] = vMax;
    annualGlobals[gBase + 1] = vRoad;
    annualGlobals[gBase + 2] = roadAlpha;
    annualGlobals[gBase + 3] = 0;
  }

  return {
    firstYear: input.firstYear,
    lastYear: input.lastYear,
    yearCount,
    modeCount,
    annualGlobals,
    modeSpeedMps,
    modeAlpha,
    roadClampDiagnostics,
  };
}
