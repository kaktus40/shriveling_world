/**
 * @module src/compute/benchmarks/cone-parity-bench
 * Reusable parity and benchmark harness comparing `cone-intersections-exhaustive`
 * (`REQ-GEN-015`) against `cone-intersections-o7` (`REQ-GEN-016`, Disk-2D).
 */

import { computeConeIntersectionsExhaustive } from "../generators/cone-intersections-exhaustive/generator.js";
import { computeConeIntersectionsO7 } from "../generators/cone-intersections-o7/generator.js";
import { computeConeLengthAndKnnBase } from "../generators/cone-length-knn-base/generator.js";
import { buildEdgeTransportAtlas } from "../generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../generators/static-city-matrices/generator.js";

/** Configuration for `runConeParityBenchmark`. */
export interface ConeParityBenchOptions {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly kSelectedNeighbor: number;
  readonly warmupRuns?: number;
  readonly measuredRuns?: number;
  readonly seed?: number;
  readonly toleranceMeters?: number;
}

/** Parity comparison summary between two `tConesMeters` arrays. */
export interface ConeParityResult {
  readonly totalRays: number;
  readonly mismatches: number;
  readonly falseMisses: number;
  readonly falseHits: number;
  readonly maxErrorMeters: number;
  readonly passed: boolean;
}

/** Timing summary for one algorithm. */
export interface ConeTimingSummary {
  readonly minMs: number;
  readonly medianMs: number;
  readonly maxMs: number;
  readonly samplesMs: readonly number[];
}

/** Signed parity + benchmark decision report (`T-REQ-GEN-016-B01`). */
export interface ConeParityBenchReport {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly kSelectedNeighbor: number;
  readonly parity: ConeParityResult;
  readonly exhaustive: ConeTimingSummary;
  readonly o7: ConeTimingSummary;
  readonly speedup: number;
  readonly decision: "keep-o7" | "fallback-exhaustive";
}

/** Synthetic irregular-`alpha` cone scenario inputs. */
export interface SyntheticConeScenario {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly kSelectedNeighbor: number;
  readonly neighborLimit: number;
  readonly cityNedToEcef: Float64Array;
  readonly rawConeRimEcef: Float32Array;
  readonly knnSelectedBySector: Int32Array;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a deterministic synthetic scenario with irregular `alpha` cones
 * (`0 rad` fast corridors vs `1.266 rad` road background).
 */
export function buildSyntheticIrregularConeScenario(
  cityCount: number,
  azimuthSampleCount: number,
  kSelectedNeighbor: number,
  seed = 42,
): SyntheticConeScenario {
  const rng = mulberry32(seed);
  const degToRad = Math.PI / 180;
  const lonLat = new Float32Array(cityCount * 2);
  for (let i = 0; i < cityCount; i += 1) {
    lonLat[i * 2] = (rng() * 8 - 4) * degToRad;
    lonLat[i * 2 + 1] = (44 + rng() * 6) * degToRad;
  }

  const cityNedToEcef = buildStaticCityMatrices(lonLat, EARTH_RADIUS_METERS);
  const knnBase = computeConeLengthAndKnnBase(cityNedToEcef, {
    earthRadiusMeters: EARTH_RADIUS_METERS,
  });

  const speedTable = computeSpeedAlphaTable({
    firstYear: 2000,
    lastYear: 2000,
    roadModeDenseIndex: 0,
    modes: [
      { code: 1, terrestrial: true },
      { code: 2, terrestrial: true },
    ],
    speedSeries: [
      { modeDenseIndex: 0, points: [{ year: 2000, speedKph: 108 }] },
      { modeDenseIndex: 1, points: [{ year: 2000, speedKph: 360 }] },
    ],
  });

  const edges = [];
  for (let i = 0; i < cityCount; i += 1) {
    const nb1 = knnBase.neighborIndexes[i * knnBase.neighborLimit];
    const nb2 = knnBase.neighborIndexes[i * knnBase.neighborLimit + 1];
    if (nb1 >= 0) {
      edges.push({
        originIndex: i,
        destIndex: nb1,
        modeDenseIndex: 1,
        eYearBegin: 1950,
        eYearEnd: 2050,
      });
    }
    if (nb2 >= 0) {
      edges.push({
        originIndex: i,
        destIndex: nb2,
        modeDenseIndex: 1,
        eYearBegin: 1950,
        eYearEnd: 2050,
      });
    }
  }

  const atlas = buildEdgeTransportAtlas({
    cityCount,
    cityNedToEcef,
    modeTerrestrial: new Uint8Array([1, 1]),
    edges,
  });

  const raw = computeRawCones({
    cityCount,
    cityNedToEcef,
    annualGlobals: speedTable.annualGlobals,
    modeAlpha: speedTable.modeAlpha,
    modeCount: speedTable.modeCount,
    yearIndex: 0,
    year: 2000,
    edgeRangesByCity: atlas.edgeRangesByCity,
    terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
    terrestrialYearBegin: atlas.terrestrialYearBegin,
    terrestrialYearEnd: atlas.terrestrialYearEnd,
    terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
    coneLengthMeters: knnBase.coneLengthMeters,
    attenuationRadians: Math.PI / 9,
    azimuthSampleCount,
  });

  return {
    cityCount,
    azimuthSampleCount,
    kSelectedNeighbor,
    neighborLimit: knnBase.neighborLimit,
    cityNedToEcef,
    rawConeRimEcef: raw.rawConeRimEcef,
    knnSelectedBySector: knnBase.neighborIndexes,
  };
}

/**
 * Compares candidate `tConesMeters` against reference `tConesMeters`.
 * Values `>= 1e30` (e.g. `1e38` GPU sentinel) are treated as `+Infinity`.
 */
export function compareConeIntersections(
  reference: Float32Array,
  candidate: Float32Array,
  toleranceMeters = 1e-2,
): ConeParityResult {
  let mismatches = 0;
  let falseMisses = 0;
  let falseHits = 0;
  let maxErrorMeters = 0;

  for (let i = 0; i < reference.length; i += 1) {
    const r = reference[i];
    const c = candidate[i];
    const rFin = Number.isFinite(r) && r < 1e30;
    const cFin = Number.isFinite(c) && c < 1e30;

    if (rFin && !cFin) {
      falseMisses += 1;
      mismatches += 1;
    } else if (!rFin && cFin) {
      falseHits += 1;
      mismatches += 1;
    } else if (rFin && cFin) {
      const err = Math.abs(r - c);
      if (err > maxErrorMeters) {
        maxErrorMeters = err;
      }
      if (err > toleranceMeters) {
        mismatches += 1;
      }
    }
  }

  return {
    totalRays: reference.length,
    mismatches,
    falseMisses,
    falseHits,
    maxErrorMeters,
    passed: mismatches === 0 && falseMisses === 0 && falseHits === 0,
  };
}

function summarizeTimings(samples: readonly number[]): ConeTimingSummary {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    minMs: sorted[0] ?? 0,
    medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
    samplesMs: samples,
  };
}

/**
 * Runs the CPU/oracle parity-first + benchmark protocol (`T-REQ-GEN-016-B01`).
 */
export function runConeParityBenchmark(
  options: ConeParityBenchOptions,
): ConeParityBenchReport {
  const warmupRuns = options.warmupRuns ?? 1;
  const measuredRuns = options.measuredRuns ?? 5;
  const toleranceMeters = options.toleranceMeters ?? 1e-2;
  const scenario = buildSyntheticIrregularConeScenario(
    options.cityCount,
    options.azimuthSampleCount,
    options.kSelectedNeighbor,
    options.seed ?? 42,
  );

  const input = {
    cityCount: scenario.cityCount,
    cityNedToEcef: scenario.cityNedToEcef,
    rawConeRimEcef: scenario.rawConeRimEcef,
    knnSelectedBySector: scenario.knnSelectedBySector,
    neighborLimit: scenario.neighborLimit,
    kSelectedNeighbor: scenario.kSelectedNeighbor,
    azimuthSampleCount: scenario.azimuthSampleCount,
  };

  const refOut = computeConeIntersectionsExhaustive(input);
  const o7Out = computeConeIntersectionsO7(input);
  const parity = compareConeIntersections(
    refOut.tConesMeters,
    o7Out.tConesMeters,
    toleranceMeters,
  );

  for (let w = 0; w < warmupRuns; w += 1) {
    computeConeIntersectionsExhaustive(input);
    computeConeIntersectionsO7(input);
  }

  const exSamples: number[] = [];
  const o7Samples: number[] = [];
  const now = () =>
    typeof performance !== "undefined" ? performance.now() : Date.now();

  for (let r = 0; r < measuredRuns; r += 1) {
    const t0 = now();
    computeConeIntersectionsExhaustive(input);
    exSamples.push(now() - t0);

    const t1 = now();
    computeConeIntersectionsO7(input);
    o7Samples.push(now() - t1);
  }

  const exhaustive = summarizeTimings(exSamples);
  const o7 = summarizeTimings(o7Samples);
  const speedup = o7.medianMs > 0 ? exhaustive.medianMs / o7.medianMs : 1;

  return {
    cityCount: options.cityCount,
    azimuthSampleCount: options.azimuthSampleCount,
    kSelectedNeighbor: options.kSelectedNeighbor,
    parity,
    exhaustive,
    o7,
    speedup,
    decision: parity.passed && speedup > 1 ? "keep-o7" : "fallback-exhaustive",
  };
}
