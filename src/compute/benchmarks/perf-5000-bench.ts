/**
 * @module src/compute/benchmarks/perf-5000-bench
 * 5000-city performance benchmark dataset and protocol helpers (`L25-PERF`, `B2`):
 * `DS-PERF-5000` (seed 42, 5000 cities, 131 years, 10 sampled years, 3.5 links/city),
 * separate cold start, uncounted warmup, 5 measured runs, and JSON report summary.
 */

import type { ComputeProfile } from "../../contracts/index.js";
import type { EdgeTransportAtlasInput } from "../generators/edge-transport-atlas/generator.js";
import type { SpeedAlphaTableInput } from "../generators/speed-alpha-table/generator.js";

type EdgeTransportInput = EdgeTransportAtlasInput["edges"][number];
type ModeSpeedSeries = SpeedAlphaTableInput["speedSeries"][number];

/** Deterministic `DS-PERF-5000` synthetic dataset. */
export interface Perf5000Dataset {
  readonly seed: number;
  readonly cityCount: number;
  readonly firstYear: number;
  readonly lastYear: number;
  readonly yearCount: number;
  readonly sampledYears: readonly number[];
  readonly cityLonLatRadians: Float32Array;
  readonly modes: readonly {
    readonly code: number;
    readonly terrestrial: boolean;
  }[];
  readonly modeTerrestrial: Uint8Array;
  readonly speedSeries: readonly ModeSpeedSeries[];
  readonly edges: readonly EdgeTransportInput[];
}

/** Per-profile benchmark summary (`B2`). */
export interface PerfProfileSummary {
  readonly profile: ComputeProfile;
  readonly supported: boolean;
  readonly coldStartMs: number;
  readonly runsMs: readonly number[];
  readonly minMs: number;
  readonly medianMs: number;
  readonly maxMs: number;
  readonly p95Ms: number;
  readonly below100msTarget: boolean;
  /** Optional per-generator median timings in milliseconds. */
  readonly perGeneratorMedianMs?: Readonly<Record<string, number>>;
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
 * Generates `DS-PERF-5000` (`seed = 42` default): 5,000 cities, 131 years (`1890..2020`),
 * 10 evenly distributed sampled years (bounds included), and 17,500 edges (3.5/city).
 */
export function buildPerf5000Dataset(seed = 42): Perf5000Dataset {
  const rng = mulberry32(seed);
  const cityCount = 5000;
  const firstYear = 1890;
  const lastYear = 2020;
  const yearCount = lastYear - firstYear + 1;

  const sampledYears: number[] = [];
  for (let i = 0; i < 10; i += 1) {
    sampledYears.push(Math.round(firstYear + (i * (lastYear - firstYear)) / 9));
  }

  const degToRad = Math.PI / 180;
  const cityLonLatRadians = new Float32Array(cityCount * 2);
  for (let c = 0; c < cityCount; c += 1) {
    cityLonLatRadians[c * 2 + 0] = (rng() * 340 - 170) * degToRad;
    cityLonLatRadians[c * 2 + 1] = (rng() * 140 - 70) * degToRad;
  }

  const modes = [
    { code: 1, terrestrial: true },
    { code: 2, terrestrial: true },
    { code: 3, terrestrial: false },
  ] as const;
  const modeTerrestrial = new Uint8Array([1, 1, 0]);
  const speedSeries: ModeSpeedSeries[] = [
    {
      modeDenseIndex: 0,
      points: [
        { year: firstYear, speedKph: 50 },
        { year: lastYear, speedKph: 130 },
      ],
    },
    {
      modeDenseIndex: 1,
      points: [
        { year: firstYear, speedKph: 100 },
        { year: lastYear, speedKph: 320 },
      ],
    },
    {
      modeDenseIndex: 2,
      points: [
        { year: firstYear, speedKph: 300 },
        { year: lastYear, speedKph: 900 },
      ],
    },
  ];

  const edgeCount = 17_500;
  const edges: EdgeTransportInput[] = new Array(edgeCount);
  for (let e = 0; e < edgeCount; e += 1) {
    const o = Math.floor(rng() * cityCount);
    let d = Math.floor(rng() * cityCount);
    if (d === o) d = (o + 1) % cityCount;
    const yb = firstYear + Math.floor(rng() * 50);
    const ye = Math.min(lastYear, yb + 30 + Math.floor(rng() * 80));
    edges[e] = {
      originIndex: o,
      destIndex: d,
      modeDenseIndex: e % 3,
      eYearBegin: yb,
      eYearEnd: ye,
    };
  }

  return {
    seed,
    cityCount,
    firstYear,
    lastYear,
    yearCount,
    sampledYears,
    cityLonLatRadians,
    modes,
    modeTerrestrial,
    speedSeries,
    edges,
  };
}

/**
 * Summarizes cold start and 5 measured runs into min/median/max/p95 (`B2`).
 */
export function summarizePerfProfile(
  profile: ComputeProfile,
  coldStartMs: number,
  runsMs: readonly number[],
  supported = true,
  perGeneratorMedianMs?: Readonly<Record<string, number>>,
): PerfProfileSummary {
  const sorted = [...runsMs].sort((a, b) => a - b);
  const minMs = sorted[0] ?? 0;
  const maxMs = sorted[sorted.length - 1] ?? 0;
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length === 0
      ? 0
      : sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
  const p95Idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * 0.95) - 1),
  );
  const p95Ms = sorted[p95Idx] ?? 0;

  return {
    profile,
    supported,
    coldStartMs,
    runsMs,
    minMs,
    medianMs,
    maxMs,
    p95Ms,
    below100msTarget: medianMs < 100,
    ...(perGeneratorMedianMs !== undefined ? { perGeneratorMedianMs } : {}),
  };
}
