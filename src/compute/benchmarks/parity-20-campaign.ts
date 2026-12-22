/**
 * @module src/compute/benchmarks/parity-20-campaign
 * Deterministic 20-city (`DS-PARITY-20`, seed 42) 10-year parity campaign (`L24-PARITY`, B1):
 * runs the full CPU oracle pipeline across 10 evenly distributed years (bounds included)
 * and measures per-generator timings, total time, and peak typed-array memory.
 */

import { computeConeGeometry } from "../generators/cone-geometry/generator.js";
import { computeConeIntersectionsExhaustive } from "../generators/cone-intersections-exhaustive/generator.js";
import { computeConeIntersectionsO7 } from "../generators/cone-intersections-o7/generator.js";
import { computeConeLengthAndKnnBase } from "../generators/cone-length-knn-base/generator.js";
import { projectConeVertices } from "../generators/cone-projection/generator.js";
import { computeCountryExtrusion } from "../generators/country-extrusion/generator.js";
import { projectCountryVertices } from "../generators/country-projection/generator.js";
import { computeCurveBaseControls } from "../generators/curve-base-controls/generator.js";
import { computeCurveGeometry } from "../generators/curve-geometry/generator.js";
import { computeCurveHeightPrecompute } from "../generators/curve-height-precompute/generator.js";
import { projectCurveVertices } from "../generators/curve-projection/generator.js";
import { buildCurveTopology } from "../generators/curve-topology/generator.js";
import {
  buildEdgeTransportAtlas,
  type EdgeTransportAtlasInput,
} from "../generators/edge-transport-atlas/generator.js";
import { regroupKnnBySectorCount } from "../generators/knn-topology-regroup/generator.js";
import { computeRawCones } from "../generators/raw-cones/generator.js";
import {
  computeSpeedAlphaTable,
  type SpeedAlphaTableInput,
} from "../generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../generators/static-city-matrices/generator.js";
import { compareConeIntersections } from "./cone-parity-bench.js";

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

/** Per-generator timing entry. */
export interface GeneratorTimingEntry {
  readonly generatorId: string;
  readonly durationMs: number;
}

/** Full B1 `DS-PARITY-20` CPU oracle campaign report. */
export interface Parity20CampaignReport {
  readonly seed: number;
  readonly cityCount: number;
  readonly sampledYears: readonly number[];
  readonly perGeneratorMs: readonly GeneratorTimingEntry[];
  readonly totalMs: number;
  readonly maxMemoryBytes: number;
  readonly coneO7MaxMismatches: number;
  readonly coneO7MaxErrorMeters: number;
  readonly curveHeightMaxErrorMeters: number;
  readonly passed: boolean;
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

/**
 * Executes the full `DS-PARITY-20` 10-year CPU oracle campaign (`B1`).
 */
export function runCpuOracleParity20Campaign(options?: {
  readonly seed?: number;
  readonly azimuthSampleCount?: number;
  readonly kSelectedNeighbor?: number;
}): Parity20CampaignReport {
  const ds = buildParity20Dataset(options?.seed ?? 42);
  const N = options?.azimuthSampleCount ?? 72;
  const kSelected = options?.kSelectedNeighbor ?? 8;
  const timings = new Map<string, number>();
  let totalMem = 0;

  const track = (id: string, dt: number, bytes = 0) => {
    timings.set(id, (timings.get(id) ?? 0) + dt);
    totalMem += bytes;
  };

  let t0 = performance.now();
  const cityNedToEcef = buildStaticCityMatrices(
    ds.cityLonLatRadians,
    EARTH_RADIUS_METERS,
  );
  track(
    "static-city-matrices",
    performance.now() - t0,
    cityNedToEcef.byteLength,
  );

  t0 = performance.now();
  const knnBase = computeConeLengthAndKnnBase(cityNedToEcef, {
    earthRadiusMeters: EARTH_RADIUS_METERS,
  });
  track(
    "cone-length-knn-base",
    performance.now() - t0,
    knnBase.neighborIndexes.byteLength +
      knnBase.neighborDistancesRadians.byteLength,
  );

  t0 = performance.now();
  const speedTable = computeSpeedAlphaTable({
    firstYear: ds.firstYear,
    lastYear: ds.lastYear,
    roadModeDenseIndex: 0,
    modes: ds.modes,
    speedSeries: ds.speedSeries,
  });
  track(
    "speed-alpha-table",
    performance.now() - t0,
    speedTable.modeAlpha.byteLength + speedTable.annualGlobals.byteLength,
  );

  t0 = performance.now();
  const atlas = buildEdgeTransportAtlas({
    cityCount: ds.cityCount,
    cityNedToEcef,
    modeTerrestrial: ds.modeTerrestrial,
    edges: ds.edges,
  });
  track(
    "edge-transport-atlas",
    performance.now() - t0,
    atlas.curveThetaRadians.byteLength,
  );

  t0 = performance.now();
  const knnRegroup = regroupKnnBySectorCount({
    cityCount: ds.cityCount,
    neighborLimit: knnBase.neighborLimit,
    neighborIndexes: knnBase.neighborIndexes,
    neighborDistancesRadians: knnBase.neighborDistancesRadians,
    neighborAzimuthBits: knnBase.neighborAzimuthBits,
    neighborCounts: knnBase.neighborCounts,
    coneSectorCount: 6,
  });
  track(
    "knn-topology-regroup",
    performance.now() - t0,
    knnRegroup.knnSelectedBySector.byteLength,
  );

  t0 = performance.now();
  const baseControls = computeCurveBaseControls({
    curveEdgeCount: atlas.curveEdgeCount,
    curveOriginIndexes: atlas.curveOriginIndexes,
    curveDestIndexes: atlas.curveDestIndexes,
    cityNedToEcef,
  });
  track(
    "curve-base-controls",
    performance.now() - t0,
    baseControls.curveBaseControls.byteLength,
  );

  t0 = performance.now();
  const curveHeights = computeCurveHeightPrecompute({
    curveEdgeCount: atlas.curveEdgeCount,
    curveYearBegin: atlas.curveYearBegin,
    curveYearEnd: atlas.curveYearEnd,
    curveModeDenseIndexes: atlas.curveModeDenseIndexes,
    curveThetaRadians: atlas.curveThetaRadians,
    curveBaseControls: baseControls.curveBaseControls,
    annualGlobals: speedTable.annualGlobals,
    modeSpeedMps: speedTable.modeSpeedMps,
    modeCount: speedTable.modeCount,
    firstYear: ds.firstYear,
    lastYear: ds.lastYear,
  });
  track(
    "curve-height-precompute",
    performance.now() - t0,
    curveHeights.curveHeightByEdgeYear.byteLength,
  );

  let coneO7MaxMismatches = 0;
  let coneO7MaxErrorMeters = 0;
  let curveHeightMaxErrorMeters = 0;
  const tPaysInf = new Float32Array(ds.cityCount * 360).fill(Math.PI / 2);
  const curveTopo = buildCurveTopology({
    maxCurves: Math.max(1, atlas.curveEdgeCount),
    pointsPerCurve: 8,
    radialSegments: 4,
    curveRenderMode: "polyline",
  });

  for (const year of ds.sampledYears) {
    const yearIndex = year - ds.firstYear;

    t0 = performance.now();
    const raw = computeRawCones({
      cityCount: ds.cityCount,
      cityNedToEcef,
      annualGlobals: speedTable.annualGlobals,
      modeAlpha: speedTable.modeAlpha,
      modeCount: speedTable.modeCount,
      yearIndex,
      year,
      edgeRangesByCity: atlas.edgeRangesByCity,
      terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      terrestrialYearBegin: atlas.terrestrialYearBegin,
      terrestrialYearEnd: atlas.terrestrialYearEnd,
      terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
      coneLengthMeters: knnBase.coneLengthMeters,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: N,
    });
    track("raw-cones", performance.now() - t0);

    t0 = performance.now();
    const exh = computeConeIntersectionsExhaustive({
      cityCount: ds.cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
      azimuthSampleCount: N,
    });
    track("cone-intersections-exhaustive", performance.now() - t0);

    t0 = performance.now();
    const o7 = computeConeIntersectionsO7({
      cityCount: ds.cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
      azimuthSampleCount: N,
    });
    track("cone-intersections-o7", performance.now() - t0);

    const parity = compareConeIntersections(
      exh.tConesMeters,
      o7.tConesMeters,
      1e-2,
    );
    coneO7MaxMismatches = Math.max(coneO7MaxMismatches, parity.mismatches);
    coneO7MaxErrorMeters = Math.max(
      coneO7MaxErrorMeters,
      parity.maxErrorMeters,
    );

    t0 = performance.now();
    const coneGeom = computeConeGeometry({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: o7.tConesMeters,
      tPaysRadians: tPaysInf,
      coneRestrictionMode: "cones-only",
    });
    track("cone-geometry", performance.now() - t0);

    t0 = performance.now();
    projectConeVertices({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneFinalEcef: coneGeom.coneFinalEcef,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });
    track("cone-projection", performance.now() - t0);

    t0 = performance.now();
    const curveGeom = computeCurveGeometry({
      curveEdgeCount: atlas.curveEdgeCount,
      yearCount: ds.yearCount,
      yearIndex,
      pointsPerCurve: 8,
      curveBaseControls: baseControls.curveBaseControls,
      curveHeightByEdgeYear: curveHeights.curveHeightByEdgeYear,
      bernsteinWeights: curveTopo.bernsteinWeights,
    });
    track("curve-geometry", performance.now() - t0);

    t0 = performance.now();
    projectCurveVertices({
      activeCurveCount: curveGeom.activeCurveCount,
      pointsPerCurve: 8,
      curveCenterlineEcef: curveGeom.curveCenterlineEcef,
      curveRenderMode: "polyline",
      curveTubeRadius: 1000,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });
    track("curve-projection", performance.now() - t0);

    t0 = performance.now();
    const ext = computeCountryExtrusion({
      vertexCount: ds.cityCount,
      countryInputVertices: ds.countryInputVertices,
      extrusion: 25_000,
    });
    track("country-extrusion", performance.now() - t0);

    t0 = performance.now();
    projectCountryVertices({
      vertexCount: ext.vertexCount,
      countryExtrudedLonLat: ext.countryExtrudedLonLat,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });
    track("country-projection", performance.now() - t0);

    for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
      const h =
        curveHeights.curveHeightByEdgeYear[e * ds.yearCount + yearIndex];
      if (!Number.isFinite(h)) {
        curveHeightMaxErrorMeters = Number.POSITIVE_INFINITY;
      }
    }
  }

  const perGeneratorMs: GeneratorTimingEntry[] = Array.from(
    timings.entries(),
  ).map(([generatorId, durationMs]) => ({ generatorId, durationMs }));
  const totalMs = perGeneratorMs.reduce((acc, e) => acc + e.durationMs, 0);

  return {
    seed: ds.seed,
    cityCount: ds.cityCount,
    sampledYears: ds.sampledYears,
    perGeneratorMs,
    totalMs,
    maxMemoryBytes: totalMem,
    coneO7MaxMismatches,
    coneO7MaxErrorMeters,
    curveHeightMaxErrorMeters,
    passed: coneO7MaxMismatches === 0 && curveHeightMaxErrorMeters < 10.0,
  };
}
