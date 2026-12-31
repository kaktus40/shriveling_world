/**
 * @module src/compute/benchmarks/parity-20-dataset
 * Deterministic `DS-PARITY-20` synthetic dataset builder (`L24-PARITY`, B1)
 * extracted from `parity-20-campaign.ts` (`LOT-22`).
 */

import type { EdgeTransportAtlasInput } from "../generators/edge-transport-atlas/generator.js";
import type { SpeedAlphaTableInput } from "../generators/speed-alpha-table/generator.js";

type EdgeTransportInput = EdgeTransportAtlasInput["edges"][number];
type ModeSpeedSeries = SpeedAlphaTableInput["speedSeries"][number];

/** Deterministic `DS-PARITY-20` synthetic dataset. */
export interface Parity20Dataset {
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
  readonly countryInputVertices: Float32Array;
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
 * Generates `DS-PARITY-20` (`seed = 42` default) with 10 evenly distributed years
 * (including `firstYear = 1900` and `lastYear = 2020`).
 */
export function buildParity20Dataset(seed = 42): Parity20Dataset {
  const rng = mulberry32(seed);
  const cityCount = 20;
  const firstYear = 1900;
  const lastYear = 2020;
  const yearCount = lastYear - firstYear + 1;

  const sampledYears: number[] = [];
  for (let i = 0; i < 10; i += 1) {
    sampledYears.push(Math.round(firstYear + (i * (lastYear - firstYear)) / 9));
  }

  const degToRad = Math.PI / 180;
  const cityLonLatRadians = new Float32Array(cityCount * 2);
  for (let c = 0; c < cityCount; c += 1) {
    cityLonLatRadians[c * 2 + 0] = (rng() * 12 - 6) * degToRad;
    cityLonLatRadians[c * 2 + 1] = (42 + rng() * 10) * degToRad;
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
        { year: firstYear, speedKph: 60 },
        { year: lastYear, speedKph: 130 },
      ],
    },
    {
      modeDenseIndex: 1,
      points: [
        { year: firstYear, speedKph: 120 },
        { year: lastYear, speedKph: 320 },
      ],
    },
    {
      modeDenseIndex: 2,
      points: [
        { year: firstYear, speedKph: 350 },
        { year: lastYear, speedKph: 900 },
      ],
    },
  ];

  const edges: EdgeTransportInput[] = [];
  for (let e = 0; e < 60; e += 1) {
    const o = Math.floor(rng() * cityCount);
    let d = Math.floor(rng() * cityCount);
    if (d === o) d = (o + 1) % cityCount;
    const yb = firstYear + Math.floor(rng() * 40);
    const ye = Math.min(lastYear, yb + 30 + Math.floor(rng() * 70));
    edges.push({
      originIndex: o,
      destIndex: d,
      modeDenseIndex: e % 3,
      eYearBegin: yb,
      eYearEnd: ye,
    });
  }

  const countryInputVertices = new Float32Array(cityCount * 4);
  for (let c = 0; c < cityCount; c += 1) {
    countryInputVertices[c * 4 + 0] = cityLonLatRadians[c * 2 + 0];
    countryInputVertices[c * 4 + 1] = cityLonLatRadians[c * 2 + 1];
    countryInputVertices[c * 4 + 2] = 0;
    countryInputVertices[c * 4 + 3] = c % 2 === 0 ? 1 : 0;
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
    countryInputVertices,
  };
}
