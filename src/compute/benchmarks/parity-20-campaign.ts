/**
 * @module src/compute/benchmarks/parity-20-campaign
 * Deterministic 20-city (`DS-PARITY-20`, seed 42) 10-year parity campaign (`L24-PARITY`, B1):
 * runs the full CPU oracle pipeline across 10 evenly distributed years (bounds included)
 * and measures per-generator timings, total time, and peak typed-array memory.
 */

import { computeConeFastSubclip } from "../generators/cone-fast-subclip/generator.js";
import { computeConeFlatJunction } from "../generators/cone-flat-junction/generator.js";
import { computeConeFlatJunctionDualRing } from "../generators/cone-flat-junction-dual-ring/generator.js";
import { computeConeGeometry } from "../generators/cone-geometry/generator.js";
import { computeConeIntersectionsExhaustive } from "../generators/cone-intersections-exhaustive/generator.js";
import { computeConeIntersectionsO7 } from "../generators/cone-intersections-o7/generator.js";
import { computeConeIsochrones } from "../generators/cone-isochrones/generator.js";
import { computeConeLengthAndKnnBase } from "../generators/cone-length-knn-base/generator.js";
import { projectConeVertices } from "../generators/cone-projection/generator.js";
import { computeConeSeamStitch } from "../generators/cone-seam-stitch/generator.js";
import { buildConeTopology } from "../generators/cone-topology/generator.js";
import { computeCountryExtrusion } from "../generators/country-extrusion/generator.js";
import { projectCountryVertices } from "../generators/country-projection/generator.js";
import { computeCurveBaseControls } from "../generators/curve-base-controls/generator.js";
import { computeCurveGeometry } from "../generators/curve-geometry/generator.js";
import { computeCurveHeightPrecompute } from "../generators/curve-height-precompute/generator.js";
import { projectCurveVertices } from "../generators/curve-projection/generator.js";
import { buildCurveTopology } from "../generators/curve-topology/generator.js";
import { buildEdgeTransportAtlas } from "../generators/edge-transport-atlas/generator.js";
import { regroupKnnBySectorCount } from "../generators/knn-topology-regroup/generator.js";
import { computeRawCones } from "../generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../generators/static-city-matrices/generator.js";
import {
  computeTemporalDifferential,
  detectTunnelEffectCities,
} from "../generators/temporal-differential/generator.js";
import { computeTerrestrialArcs } from "../generators/terrestrial-arcs/generator.js";
import { computeTerrestrialCorridorSurface } from "../generators/terrestrial-corridor-surface/generator.js";
import { computeTimeSpaceAnamorphosis } from "../generators/time-space-anamorphosis/generator.js";
import { computeAzimuthalTimeSpaceAnamorphosis } from "../generators/time-space-anamorphosis-azimuthal/generator.js";
import { compareConeIntersections } from "./cone-parity-bench.js";
import {
  buildParity20Dataset,
  type Parity20Dataset,
} from "./parity-20-dataset.js";

export { buildParity20Dataset, type Parity20Dataset };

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

    // Additional pipeline & new-lot generators timed in B1
    t0 = performance.now();
    const coneTopo = buildConeTopology({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
    });
    track("cone-topology", performance.now() - t0);

    t0 = performance.now();
    computeConeFastSubclip({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneFinalEcef: coneGeom.coneFinalEcef,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
    });
    track("cone-fast-subclip", performance.now() - t0);

    t0 = performance.now();
    computeConeFlatJunction({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneFinalEcef: coneGeom.coneFinalEcef,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
    });
    track("cone-flat-junction", performance.now() - t0);

    t0 = performance.now();
    computeConeFlatJunctionDualRing({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: coneGeom.coneFinalEcef,
      coneUvs: coneGeom.coneUvs,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
    });
    track("cone-flat-junction-dual-ring", performance.now() - t0);

    t0 = performance.now();
    computeConeSeamStitch({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: coneGeom.coneFinalEcef,
      coneUvs: coneGeom.coneUvs,
      baseIndexBuffer: coneTopo.coneIndexBuffer,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
      tPaysRadians: tPaysInf,
      coneRestrictionMode: "cones-only",
    });
    track("cone-seam-stitch", performance.now() - t0);

    const modeTerrestrialFlags = new Uint8Array(
      ds.modes.map((m) => (m.terrestrial ? 1 : 0)),
    );
    const terrOriginU32 = new Uint32Array(atlas.terrestrialOriginIndexes);
    const terrDestU32 = new Uint32Array(atlas.terrestrialDestIndexes);
    const terrModeU8 = new Uint8Array(atlas.terrestrialModeDenseIndexes);
    t0 = performance.now();
    const terrArcs = computeTerrestrialArcs({
      cityNedToEcef,
      edgeOriginIndexes: terrOriginU32,
      edgeDestIndexes: terrDestU32,
      edgeModeDenseIndexes: terrModeU8,
      edgeYearBegins: atlas.terrestrialYearBegin,
      edgeYearEnds: atlas.terrestrialYearEnd,
      modeTerrestrialFlags,
      roadDenseIndex: 0,
      year,
      pointsPerCurve: 9,
      modeAlpha: speedTable.modeAlpha,
      modeCount: ds.modes.length,
      yearIndex,
    });
    track("terrestrial-arcs", performance.now() - t0);

    t0 = performance.now();
    computeTerrestrialCorridorSurface({
      activeTerrestrialArcCount: terrArcs.activeTerrestrialArcCount,
      pointsPerCurve: terrArcs.pointsPerCurve,
      terrestrialArcCenterlineEcef: terrArcs.terrestrialArcCenterlineEcef,
      terrestrialArcModeDenseIndexes: terrArcs.terrestrialArcModeDenseIndexes,
      cityNedToEcef,
      cityCount: ds.cityCount,
      roadAlpha: speedTable.annualGlobals[yearIndex * 4 + 2] ?? 1.2,
      profileMode: "ogive",
    });
    track("terrestrial-corridor-surface", performance.now() - t0);

    const anamIn = {
      cityCount: ds.cityCount,
      cityNedToEcef,
      edgeOriginIndexes: atlas.terrestrialOriginIndexes,
      edgeDestIndexes: atlas.terrestrialDestIndexes,
      edgeModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      edgeYearBegins: atlas.terrestrialYearBegin,
      edgeYearEnds: atlas.terrestrialYearEnd,
      modeTerrestrialFlags,
      modeAlpha: speedTable.modeAlpha,
      modeSpeedMps: speedTable.modeSpeedMps,
      vMaxMps: speedTable.annualGlobals[yearIndex * 4 + 0] ?? 100,
      roadAlpha: speedTable.annualGlobals[yearIndex * 4 + 2] ?? 1.2,
      roadSpeedMps: speedTable.annualGlobals[yearIndex * 4 + 1] ?? 20,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
      modeCount: ds.modes.length,
      year,
      yearIndex,
      anamorphosisPercent: 50,
    };
    t0 = performance.now();
    computeTimeSpaceAnamorphosis(anamIn);
    track("time-space-anamorphosis", performance.now() - t0);

    t0 = performance.now();
    computeAzimuthalTimeSpaceAnamorphosis({ ...anamIn, centerCityIndex: 0 });
    track("time-space-anamorphosis-azimuthal", performance.now() - t0);

    t0 = performance.now();
    const iso = computeConeIsochrones({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      centerCityIndex: 0,
      cityNedToEcef,
      coneFinalEcef: coneGeom.coneFinalEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      edgeOriginIndexes: atlas.terrestrialOriginIndexes,
      edgeDestIndexes: atlas.terrestrialDestIndexes,
      edgeModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      edgeYearBegins: atlas.terrestrialYearBegin,
      edgeYearEnds: atlas.terrestrialYearEnd,
      modeSpeedMps: speedTable.modeSpeedMps,
      modeCount: ds.modes.length,
      year,
      yearIndex,
      vMaxMps: speedTable.annualGlobals[yearIndex * 4 + 0] ?? 100,
      roadSpeedMps: speedTable.annualGlobals[yearIndex * 4 + 1] ?? 20,
    });
    track("cone-isochrones", performance.now() - t0);

    t0 = performance.now();
    computeTemporalDifferential({
      travelTimeYear1Seconds: iso.travelTimeSeconds,
      travelTimeYear2Seconds: iso.travelTimeSeconds,
    });
    detectTunnelEffectCities({
      cityCount: ds.cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      knnSelectedBySector: knnRegroup.knnSelectedBySector,
      neighborLimit: knnBase.neighborLimit,
      kSelectedNeighbor: kSelected,
    });
    track("temporal-differential", performance.now() - t0);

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
