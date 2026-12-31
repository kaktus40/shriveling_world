/**
 * @module src/ui/viewport-benchmarks
 * Modular benchmark helpers extracted from `viewport-runtime.ts` for live UI
 * comparison of `cone-intersections` (O7 vs Exhaustive) and
 * `cone-flat-junction` (Piste A vs Piste B).
 */

import { computeConeGeometry } from "../compute/generators/cone-geometry/generator.js";
import { computeConeIntersectionsExhaustive } from "../compute/generators/cone-intersections-exhaustive/generator.js";
import type { computeConeLengthAndKnnBase } from "../compute/generators/cone-length-knn-base/generator.js";
import type { buildEdgeTransportAtlas } from "../compute/generators/edge-transport-atlas/generator.js";
import { regroupKnnBySectorCount } from "../compute/generators/knn-topology-regroup/generator.js";
import { computeRawCones } from "../compute/generators/raw-cones/generator.js";
import type { computeSpeedAlphaTable } from "../compute/generators/speed-alpha-table/generator.js";
import { EARTH_RADIUS_METERS } from "../compute/generators/static-city-matrices/generator.js";
import type { ComputeProfile } from "../contracts/index.js";
import type { PreparedDataset } from "../core/data/preparation.js";
import type { GpuFlatJunctionRunner } from "./gpu-flat-junction-runner.js";
import type { GpuO7Runner } from "./gpu-o7-runner.js";
import type { UiControlsState } from "./shell-state.js";

/** Result of `Compare O7 vs Exhaustive`. */
export interface ConeVariantBenchmarkResult {
  readonly o7Ms: number;
  readonly exhaustiveMs: number;
  readonly maxDiffMeters: number;
}

/** Result of `Compare Piste A vs Piste B`. */
export interface FlatJunctionBenchmarkResult {
  readonly pisteAMs: number;
  readonly pisteBMs: number;
  readonly pisteATriangles: number;
  readonly pisteBTriangles: number;
}

/** Shared inputs needed by viewport variant benchmarks. */
export interface BenchmarkDatasetContext {
  readonly prepared: PreparedDataset;
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array;
  readonly knnBase: ReturnType<typeof computeConeLengthAndKnnBase>;
  readonly atlas: ReturnType<typeof buildEdgeTransportAtlas>;
  readonly speedTable: ReturnType<typeof computeSpeedAlphaTable>;
}

function maskKnn(
  knnSelectedBySector: Int32Array,
  cityCount: number,
  neighborLimit: number,
  kMax: number,
): Int32Array {
  if (kMax >= neighborLimit) return knnSelectedBySector;
  const out = new Int32Array(knnSelectedBySector.length);
  out.set(knnSelectedBySector);
  for (let c = 0; c < cityCount; c += 1) {
    const base = c * neighborLimit;
    for (let k = kMax; k < neighborLimit; k += 1) {
      out[base + k] = -1;
    }
  }
  return out;
}

function buildBenchRawAndKnn(
  ctx: BenchmarkDatasetContext,
  controls: UiControlsState,
) {
  const yi = Math.max(
    0,
    Math.min(
      ctx.speedTable.yearCount - 1,
      Math.floor(controls.year) - ctx.prepared.yearSpan.firstYear,
    ),
  );
  const facetCount = controls.coneFacetCount;
  const coneSlopeMode =
    controls.coneShapeMode === "fastest-terrestrial"
      ? "fastest-terrestrial"
      : "road-only";
  const raw = computeRawCones({
    cityCount: ctx.cityCount,
    cityNedToEcef: ctx.cityNedToEcef,
    annualGlobals: ctx.speedTable.annualGlobals,
    modeAlpha: ctx.speedTable.modeAlpha,
    modeCount: ctx.speedTable.modeCount,
    yearIndex: yi,
    year: Math.floor(controls.year),
    edgeRangesByCity: ctx.atlas.edgeRangesByCity,
    terrestrialModeDenseIndexes: ctx.atlas.terrestrialModeDenseIndexes,
    terrestrialYearBegin: ctx.atlas.terrestrialYearBegin,
    terrestrialYearEnd: ctx.atlas.terrestrialYearEnd,
    terrestrialAzimuthRadians: ctx.atlas.terrestrialAzimuthRadians,
    coneLengthMeters: Math.max(
      ctx.knnBase.coneLengthMeters,
      EARTH_RADIUS_METERS * 2,
    ),
    attenuationRadians: Math.PI / 9,
    azimuthSampleCount: facetCount,
    coneShapeMode: coneSlopeMode,
  });
  const knnRegroup = regroupKnnBySectorCount({
    cityCount: ctx.cityCount,
    neighborLimit: ctx.knnBase.neighborLimit,
    neighborIndexes: ctx.knnBase.neighborIndexes,
    neighborDistancesRadians: ctx.knnBase.neighborDistancesRadians,
    neighborAzimuthBits: ctx.knnBase.neighborAzimuthBits,
    neighborCounts: ctx.knnBase.neighborCounts,
    coneSectorCount: controls.coneSectorCount,
  });
  const limit = ctx.knnBase.neighborLimit;
  const kMax = Math.max(0, Math.min(limit, controls.kSelectedNeighbor));
  const knnMasked = maskKnn(
    knnRegroup.knnSelectedBySector,
    ctx.cityCount,
    limit,
    kMax,
  );
  return { raw, knnMasked, limit, kMax, facetCount };
}

/** Benchmarks GPU O7 vs CPU Exhaustive on the active dataset and year. */
export async function runConeVariantBenchmark(
  ctx: BenchmarkDatasetContext,
  controls: UiControlsState,
  activeProfile: ComputeProfile,
  gpuO7: GpuO7Runner,
): Promise<ConeVariantBenchmarkResult> {
  const { raw, knnMasked, limit, kMax, facetCount } = buildBenchRawAndKnn(
    ctx,
    controls,
  );
  const input = {
    cityCount: ctx.cityCount,
    cityNedToEcef: ctx.cityNedToEcef,
    rawConeRimEcef: raw.rawConeRimEcef,
    knnSelectedBySector: knnMasked,
    neighborLimit: limit,
    kSelectedNeighbor: kMax,
    azimuthSampleCount: facetCount,
    coneAlphaByRay: raw.coneAlphaByRay,
    ignoreSteeperEngulfed: controls.coneShapeMode === "fastest-terrestrial",
  };
  const t0 = performance.now();
  const o7Out = await gpuO7.run(activeProfile, input);
  const o7Ms = performance.now() - t0;
  const t1 = performance.now();
  const exhOut = computeConeIntersectionsExhaustive(input).tConesMeters;
  const exhaustiveMs = performance.now() - t1;
  let maxDiffMeters = 0;
  for (let i = 0; i < o7Out.length; i += 1) {
    const a = o7Out[i];
    const b = exhOut[i];
    if (Number.isFinite(a) && Number.isFinite(b)) {
      maxDiffMeters = Math.max(maxDiffMeters, Math.abs(a - b));
    }
  }
  return { o7Ms, exhaustiveMs, maxDiffMeters };
}

/** Benchmarks Piste A (V-Fold Strip) vs Piste B (Dual-Ring Unified Mesh). */
export async function runFlatJunctionBenchmark(
  ctx: BenchmarkDatasetContext,
  controls: UiControlsState,
  activeProfile: ComputeProfile,
  gpuO7: GpuO7Runner,
  gpuFlatJunction: GpuFlatJunctionRunner,
): Promise<FlatJunctionBenchmarkResult> {
  const { raw, knnMasked, limit, kMax, facetCount } = buildBenchRawAndKnn(
    ctx,
    controls,
  );
  const tConesMeters = await gpuO7.run(activeProfile, {
    cityCount: ctx.cityCount,
    cityNedToEcef: ctx.cityNedToEcef,
    rawConeRimEcef: raw.rawConeRimEcef,
    knnSelectedBySector: knnMasked,
    neighborLimit: limit,
    kSelectedNeighbor: kMax,
    azimuthSampleCount: facetCount,
    coneAlphaByRay: raw.coneAlphaByRay,
    ignoreSteeperEngulfed: true,
  });
  const geom = computeConeGeometry({
    cityCount: ctx.cityCount,
    azimuthSampleCount: facetCount,
    cityNedToEcef: ctx.cityNedToEcef,
    rawConeRimEcef: raw.rawConeRimEcef,
    coneAlphaByRay: raw.coneAlphaByRay,
    tConesMeters,
    tPaysRadians: new Float32Array(ctx.cityCount * facetCount).fill(
      Number.POSITIVE_INFINITY,
    ),
    coneRestrictionMode: controls.coneRestrictionMode,
  });

  const t0 = performance.now();
  const resA = await gpuFlatJunction.runPisteA(activeProfile, {
    cityCount: ctx.cityCount,
    azimuthSampleCount: facetCount,
    cityNedToEcef: ctx.cityNedToEcef,
    coneAlphaByRay: raw.coneAlphaByRay,
    coneFinalEcef: geom.coneFinalEcef,
    knnSelectedBySector: knnMasked,
    neighborLimit: limit,
    kSelectedNeighbor: kMax,
  });
  const pisteAMs = performance.now() - t0;

  const t1 = performance.now();
  const resB = await gpuFlatJunction.runPisteB(activeProfile, {
    cityCount: ctx.cityCount,
    azimuthSampleCount: facetCount,
    cityNedToEcef: ctx.cityNedToEcef,
    coneAlphaByRay: raw.coneAlphaByRay,
    coneModeIndexByRay: raw.coneModeIndexByRay,
    coneFinalEcef: geom.coneFinalEcef,
    coneUvs: geom.coneUvs,
    knnSelectedBySector: knnMasked,
    neighborLimit: limit,
    kSelectedNeighbor: kMax,
  });
  const pisteBMs = performance.now() - t1;

  const pisteATriangles =
    ctx.cityCount * facetCount + Math.floor(resA.junctionIndices.length / 3);
  const pisteBTriangles = Math.floor(resB.indexBuffer.length / 3);
  return { pisteAMs, pisteBMs, pisteATriangles, pisteBTriangles };
}
