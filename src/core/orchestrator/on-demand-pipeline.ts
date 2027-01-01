/**
 * @module src/core/orchestrator/on-demand-pipeline
 * Agnostic on-demand orchestrator pipeline adapter owned by `src/core/orchestrator/`
 * (`LOT-20`/`LOT-21`/`LOT-B`). Delegates all generator execution and GPU islands
 * to `CoreOrchestrator.replayNow()` without hardcoding generator IDs.
 */

import {
  type ComputeProfile,
  type DagSnapshot,
  EARTH_RADIUS_METERS,
  type Orchestrator,
  type VariantGroupState,
} from "../../contracts/index.js";
import type { PublishedMeshPayload } from "../../scene/adapter.js";
import { createBrowserShrivelingCore } from "./browser-core.js";
import {
  type PreparedGpuSceneCache,
  syncDatasetCacheToOrchestrator,
} from "./dataset-pipeline.js";
import {
  interpolateYearSpeedTables,
  replayTriggerAndRead,
  resolveActiveCityMatrices,
  syncVariantSelectionsToOrchestrator,
} from "./pipeline-anamorphosis-stage.js";
import {
  type CachedConesEcef,
  evaluateConeStageEcef,
  packProjectedConesMesh,
} from "./pipeline-cone-stage.js";
import {
  evaluateCurveAndCorridorStage,
  packProjectedCurvesMesh,
} from "./pipeline-curve-stage.js";

export interface ExtrudedCountryMeshMeta {
  readonly vertexCount: number;
  readonly countryInputVertices: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
}

export interface OnDemandPipelineControls {
  readonly year: number;
  readonly coneShapeMode: "deformed" | "road-only" | "fastest-terrestrial";
  readonly corridorProfileMode: "ogive" | "smooth" | "angular" | "far-cone";
  readonly coneRestrictionMode:
    | "raw"
    | "cones-only"
    | "countries-only"
    | "countries-and-cones";
  readonly coneFacetCount: number;
  readonly coneSectorCount: number;
  readonly kSelectedNeighbor: number;
  readonly countryExtrusion: number;
  readonly curveShape: "smooth" | "broken";
  readonly curvePointsPerCurve: number;
  readonly arcThickness: number;
  readonly showTerrestrialArcs: boolean;
  readonly saddleWidthKm: number;
  readonly useSaddleTexture: boolean;
  readonly saddleColor: string;
  readonly anamorphosisPercent: number;
  readonly selectedCityCode?: number | null;
  readonly modeColors: Readonly<Record<number, string>>;
  readonly modeCurveShapes: Readonly<
    Record<number, "smooth" | "broken" | "ignore">
  >;
  readonly modeArcElevations: Readonly<Record<number, "below" | "above">>;
  readonly activeVariants: Readonly<Record<string, string>>;
  readonly visibility: {
    readonly countries: boolean;
    readonly cones: boolean;
    readonly curves: boolean;
    readonly cities: boolean;
    readonly labels: boolean;
  };
}

export interface OnDemandScenePackers<
  TControls = OnDemandPipelineControls,
  TScratch = unknown,
> {
  readonly scratch: TScratch & {
    knnMasked: Int32Array | null;
    countryUnprojected: Float32Array | null;
    coneUnprojected: Float32Array | null;
    curveUnprojected: Float32Array | null;
  };
  maskKnnForKMax(
    knn: Int32Array,
    cityCount: number,
    limit: number,
    kMax: number,
    scratch: Int32Array | null,
  ): { knn: Int32Array; scratch: Int32Array | null };
  packUnprojectedCountries(
    vertexCount: number,
    lonLat: Float32Array,
    scratch: TScratch & { countryUnprojected: Float32Array | null },
  ): Float32Array;
  packUnprojectedCones(
    cityCount: number,
    facetCount: number,
    cityMatrices: Float64Array | Float32Array,
    coneFinalEcef: Float32Array,
    scratch: TScratch & { coneUnprojected: Float32Array | null },
  ): Float32Array;
  packUnprojectedConeUvs(
    cityCount: number,
    facetCount: number,
    cityMatrices: Float64Array | Float32Array,
    coneUvs: Float32Array,
    scratch: TScratch,
  ): Float32Array;
  packConeColors(
    cityCount: number,
    facetCount: number,
    modeIndexByRay: Uint8Array,
    prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"],
    controls: TControls,
    scratch: TScratch,
  ): Float32Array;
  packStitchedConeColors(
    modeIndexByVertex: Uint8Array,
    prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"],
    controls: TControls,
  ): Float32Array;
  packUnprojectedCurves(
    maxCurves: number,
    activeCount: number,
    pts: number,
    centerlines: Float32Array,
    scratch: TScratch & { curveUnprojected: Float32Array | null },
  ): Float32Array;
  packTerrestrialArcColors(
    activeCount: number,
    pts: number,
    modeIndexes: Uint32Array,
    prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"],
    controls: TControls,
  ): Float32Array;
  filterAerialCurves(
    centerlines: Float32Array,
    heights: Float32Array,
    yearCount: number,
    yearIndex: number,
    curveEdgeCount: number,
    pts: number,
    modeIndexes: Uint32Array,
    prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"],
    controls: TControls,
  ): { count: number; centerlines: Float32Array; colors: Float32Array };
  resolveModeCurveShape(
    prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"],
    modeIdx: number,
    controls: TControls,
  ): "smooth" | "broken" | "ignore";
  packTubeFromCenterlines(
    centerlines: Float32Array,
    colors: Float32Array,
    activeCount: number,
    pts: number,
    radialSegments: number,
    radius: number,
  ): { vertices: Float32Array; colors: Float32Array };
  appendEndpointSpheres(
    tubeVertices: Float32Array,
    tubeColors: Float32Array,
    baseIndices: Uint32Array,
    baseIndexCount: number,
    centerlines: Float32Array,
    colors: Float32Array,
    activeCount: number,
    pts: number,
    radialSegments: number,
    radius: number,
  ): {
    vertices: Float32Array;
    colors: Float32Array;
    indices: Uint32Array;
    drawIndexCount: number;
  };
}

export interface OnDemandPipelineOutputs {
  readonly countries?: PublishedMeshPayload;
  readonly cones?: PublishedMeshPayload;
  readonly corridors?: PublishedMeshPayload;
  readonly curves?: PublishedMeshPayload;
  readonly cities?: PublishedMeshPayload;
  readonly activeAnnualGlobals: Float32Array;
  readonly yearIndex: number;
}

export interface OnDemandViewportPipeline<
  TControls extends OnDemandPipelineControls = OnDemandPipelineControls,
> {
  evaluate(
    cache: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>,
    controls: TControls,
    activeProfile: ComputeProfile,
  ): Promise<OnDemandPipelineOutputs>;
  invalidate(opts?: { cones?: boolean; curves?: boolean }): void;
  getVariantGroups(
    activeVariants?: Readonly<Record<string, string>>,
  ): readonly VariantGroupState[];
  getOrchestratorAsync(profile: ComputeProfile): Promise<Orchestrator | null>;
  getDagSnapshot(): DagSnapshot | null;
  getDagSnapshotAsync(): Promise<DagSnapshot | null>;
  getCachedExportData(): {
    readonly countries: PublishedMeshPayload | null;
    readonly cones: PublishedMeshPayload | null;
    readonly corridors: PublishedMeshPayload | null;
    readonly curvesEcef: {
      readonly activeCurveCount: number;
      readonly pointsPerCurve: number;
      readonly curveCenterlineEcef: Float32Array;
    } | null;
  };
  dispose(): void;
  setCoreOrchestratorForTest?(orchestrator: Orchestrator): void;
}

/**
 * Creates the orchestrator-owned on-demand compute pipeline with incremental
 * stage caching and GPU runners.
 */
export function createOnDemandViewportPipeline<
  TControls extends OnDemandPipelineControls = OnDemandPipelineControls,
  TScratch = unknown,
>(
  packers: OnDemandScenePackers<TControls, TScratch>,
): OnDemandViewportPipeline<TControls> {
  let coreOrchestrator: Orchestrator | null = null;
  let coreInitPromise: Promise<void> | null = null;
  let activeCoreProfile: ComputeProfile | null = null;
  const createOrchWithFallback = async (
    profile: ComputeProfile,
  ): Promise<Orchestrator> => {
    const core = createBrowserShrivelingCore();
    const order: ComputeProfile[] =
      profile === "webgpu" ? ["webgpu", "webgl2"] : ["webgl2"];
    let lastErr: unknown = null;
    for (const candidate of order) {
      try {
        return await core.createOrchestrator({
          profile: candidate,
          mode: "production",
          sceneContext: { renderer: "three", scene: null },
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr ?? new Error("CoreOrchestrator init failed");
  };
  const ensureCoreOrchestrator = (profile: ComputeProfile): Promise<void> => {
    if (coreInitPromise && activeCoreProfile === profile)
      return coreInitPromise;
    const prevOrch = coreOrchestrator;
    coreOrchestrator = null;
    activeCoreProfile = profile;
    const nextPromise = Promise.resolve(prevOrch?.dispose())
      .then(() => createOrchWithFallback(profile))
      .then((orch) => {
        coreOrchestrator = orch;
      })
      .catch((err) => {
        console.error(
          "[on-demand-pipeline] CoreOrchestrator init failed:",
          err,
        );
      });
    coreInitPromise = nextPromise;
    return nextPromise;
  };
  void ensureCoreOrchestrator("webgl2");

  let cachedKnnSectorCount = -1;
  let cachedKnnSelected: Int32Array | null = null;
  let cachedConeFacetCount = -1;
  let cachedConeIndexBuffer: Uint32Array | null = null;
  let cachedCountryExtrusion = Number.NaN;
  let cachedCountryExtrudedLonLat: Float32Array | null = null;
  let cachedConesKey = "";
  let cachedConesEcef: CachedConesEcef | null = null;
  let cachedCurvesKey = "";
  let cachedCurvesEcef: {
    activeCurveCount: number;
    pointsPerCurve: number;
    curveCenterlineEcef: Float32Array;
    curveIndexBuffer: Uint32Array;
    curveModeDenseIndexes: Uint32Array;
  } | null = null;
  let reusableCurveColors: Float32Array | null = null;
  let cachedCountriesProjected: PublishedMeshPayload | null = null;
  let cachedConesProjected: PublishedMeshPayload | null = null;
  let cachedCorridorsProjected: PublishedMeshPayload | null = null;
  let cachedCurvesProjected: PublishedMeshPayload | null = null;
  let cachedCitiesProjected: PublishedMeshPayload | null = null;

  return {
    setCoreOrchestratorForTest(orchestrator: Orchestrator) {
      coreOrchestrator = orchestrator;
    },
    invalidate(opts) {
      if (opts?.cones || opts?.curves) {
        if (opts.cones) cachedConesKey = "";
        if (opts.curves) cachedCurvesKey = "";
        return;
      }
      cachedKnnSectorCount = -1;
      cachedKnnSelected = null;
      packers.scratch.knnMasked = null;
      cachedCountryExtrusion = Number.NaN;
      cachedCountryExtrudedLonLat = null;
      packers.scratch.countryUnprojected = null;
      cachedConesKey = "";
      cachedConesEcef = null;
      packers.scratch.coneUnprojected = null;
      cachedCurvesKey = "";
      cachedCurvesEcef = null;
      packers.scratch.curveUnprojected = null;
      cachedCountriesProjected = null;
      cachedConesProjected = null;
      cachedCorridorsProjected = null;
      cachedCurvesProjected = null;
      cachedCitiesProjected = null;
    },
    async evaluate(cache, controls, activeProfile) {
      const {
        prepared,
        cityCount,
        cityNedToEcef,
        speedTable,
        atlas,
        countryMesh,
      } = cache;

      const yearFloat = Math.max(
        0,
        Math.min(
          prepared.yearSpan.yearCount - 1,
          controls.year - prepared.yearSpan.firstYear,
        ),
      );
      const { yearIndex, activeAnnualGlobals, activeModeAlpha } =
        interpolateYearSpeedTables(
          speedTable,
          yearFloat,
          prepared.yearSpan.yearCount,
        );

      const facetCount = Math.max(12, controls.coneFacetCount);
      const curvePoints =
        controls.curveShape === "broken"
          ? 3
          : Math.max(6, Math.min(64, controls.curvePointsPerCurve));
      const modeColorKey = Object.entries(controls.modeColors)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([k, v]) => `${k}=${v}`)
        .join(",");
      const modeShapeKey = Object.entries(controls.modeCurveShapes)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([k, v]) => `${k}=${v}`)
        .join(",");
      const modeElevKey = Object.entries(controls.modeArcElevations)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([k, v]) => `${k}=${v}`)
        .join(",");
      const variantKey = Object.entries(controls.activeVariants)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, v]) => `${k}=${v}`)
        .join(",");

      const conesKey = `${yearFloat.toFixed(2)}:${controls.coneShapeMode}:${controls.coneRestrictionMode}:${facetCount}:${controls.coneSectorCount}:${controls.kSelectedNeighbor}:${controls.anamorphosisPercent}:${controls.selectedCityCode ?? ""}:${variantKey}:${modeShapeKey}:${modeColorKey}`;
      const conesDirty = conesKey !== cachedConesKey;
      const curvesKey = `${yearFloat.toFixed(2)}:${controls.curveShape}:${modeShapeKey}:${modeElevKey}:${curvePoints}:${controls.showTerrestrialArcs}:${controls.arcThickness}:${controls.coneShapeMode}:${controls.corridorProfileMode}:${controls.saddleWidthKm}:${controls.useSaddleTexture}:${controls.saddleColor}:${controls.anamorphosisPercent}:${controls.selectedCityCode ?? ""}:${variantKey}:${facetCount}:${modeColorKey}`;
      const curvesDirty = curvesKey !== cachedCurvesKey;
      const extDirty = controls.countryExtrusion !== cachedCountryExtrusion;

      await ensureCoreOrchestrator(activeProfile);
      if (coreOrchestrator) {
        syncDatasetCacheToOrchestrator(cache, coreOrchestrator);
        syncVariantSelectionsToOrchestrator(
          coreOrchestrator,
          controls.activeVariants,
        );
        if (controls.selectedCityCode !== undefined) {
          coreOrchestrator.setParameter?.(
            "selectedCityCode",
            controls.selectedCityCode,
          );
        }
      }

      if (controls.visibility.countries && countryMesh) {
        if (extDirty || !cachedCountryExtrudedLonLat) {
          coreOrchestrator?.setParameter?.(
            "extrusion",
            -(controls.countryExtrusion / 100) * EARTH_RADIUS_METERS,
          );
          cachedCountryExtrudedLonLat =
            (await replayTriggerAndRead<Float32Array>(
              coreOrchestrator,
              ["extrusion"],
              "countryExtrudedLonLat",
            )) ?? new Float32Array(countryMesh.vertexCount * 4);
          cachedCountryExtrusion = controls.countryExtrusion;
        }
        if (extDirty || !cachedCountriesProjected) {
          cachedCountriesProjected = {
            vertices: packers.packUnprojectedCountries(
              countryMesh.vertexCount,
              cachedCountryExtrudedLonLat,
              packers.scratch,
            ),
            indices: countryMesh.indices,
            uvs: countryMesh.uvs,
            gpuProjected: true,
            isLonLat: true,
          };
        }
      }

      if (
        cityCount > 0 &&
        (controls.coneSectorCount !== cachedKnnSectorCount ||
          !cachedKnnSelected)
      ) {
        coreOrchestrator?.setParameter?.(
          "coneSectorCount",
          controls.coneSectorCount,
        );
        cachedKnnSelected =
          (await replayTriggerAndRead<Int32Array>(
            coreOrchestrator,
            ["coneSectorCount"],
            "knnSelectedBySector",
          )) ?? new Int32Array(0);
        cachedKnnSectorCount = controls.coneSectorCount;
      }

      if (controls.visibility.cones && cityCount > 0) {
        if (facetCount !== cachedConeFacetCount || !cachedConeIndexBuffer) {
          coreOrchestrator?.setParameter?.("azimuthSampleCount", facetCount);
          cachedConeIndexBuffer =
            (await replayTriggerAndRead<Uint32Array>(
              coreOrchestrator,
              ["coneAngularPrecision"],
              "coneIndexBuffer",
            )) ?? new Uint32Array(0);
          cachedConeFacetCount = facetCount;
        }
        if (conesDirty || !cachedConesEcef) {
          cachedConesEcef = await evaluateConeStageEcef({
            cache,
            controls,
            activeAnnualGlobals,
            activeModeAlpha,
            yearIndex,
            facetCount,
            coreOrchestrator,
          });
          cachedConesKey = conesKey;
        }
        if (conesDirty || !cachedConesProjected) {
          const activeCityMatrices = resolveActiveCityMatrices(
            coreOrchestrator,
            cache,
            controls,
          );
          cachedConesProjected = packProjectedConesMesh({
            conesEcef: cachedConesEcef,
            prepared,
            controls,
            packers,
            cityCount,
            facetCount,
            activeCityMatrices,
            baseConeIndexBuffer: cachedConeIndexBuffer,
          });
        }
      } else if (
        controls.anamorphosisPercent > 0 &&
        cityCount > 0 &&
        coreOrchestrator?.replayNow
      ) {
        coreOrchestrator.setParameter?.("year", Math.floor(controls.year));
        coreOrchestrator.setParameter?.("yearIndex", yearIndex);
        coreOrchestrator.setParameter?.(
          "anamorphosisPercent",
          controls.anamorphosisPercent,
        );
        await coreOrchestrator.replayNow([
          "year",
          "anamorphosisPercent",
          "selectedCityCode",
        ]);
      }
      const activeCityMatrices = resolveActiveCityMatrices(
        coreOrchestrator,
        cache,
        controls,
      );

      if (
        (controls.visibility.curves &&
          (atlas.curveEdgeCount > 0 || controls.showTerrestrialArcs)) ||
        (controls.visibility.cones && controls.coneShapeMode === "deformed")
      ) {
        if (curvesDirty || !cachedCurvesEcef) {
          const curveStage = await evaluateCurveAndCorridorStage({
            cache,
            controls,
            packers,
            activeCityMatrices,
            activeAnnualGlobals,
            activeModeAlpha,
            yearIndex,
            curvePoints,
            facetCount,
            coreOrchestrator,
          });
          cachedCurvesEcef = curveStage.curvesEcef;
          reusableCurveColors = curveStage.curveColors;
          cachedCorridorsProjected = curveStage.corridorsProjected;
          cachedCurvesKey = curvesKey;
        }
        if (curvesDirty || !cachedCurvesProjected) {
          cachedCurvesProjected = packProjectedCurvesMesh({
            curvesEcef: cachedCurvesEcef,
            curveColors:
              reusableCurveColors ??
              new Float32Array(
                cachedCurvesEcef.activeCurveCount * curvePoints * 3,
              ),
            controls,
            packers,
            facetCount,
          });
        }
      }

      if (
        controls.visibility.cities &&
        cityCount > 0 &&
        !cachedCitiesProjected
      ) {
        const verts = new Float32Array(cityCount * 3);
        for (let c = 0; c < cityCount; c += 1) {
          verts[c * 3 + 0] = cityNedToEcef[c * 16 + 12];
          verts[c * 3 + 1] = cityNedToEcef[c * 16 + 13];
          verts[c * 3 + 2] = cityNedToEcef[c * 16 + 14];
        }
        cachedCitiesProjected = {
          vertices: verts,
          indices: new Uint32Array(0),
          entityCount: cityCount,
          gpuProjected: true,
        };
      }

      return {
        countries: controls.visibility.countries
          ? (cachedCountriesProjected ?? undefined)
          : undefined,
        cones: controls.visibility.cones
          ? (cachedConesProjected ?? undefined)
          : undefined,
        corridors:
          controls.visibility.cones && controls.coneShapeMode === "deformed"
            ? (cachedCorridorsProjected ?? undefined)
            : undefined,
        curves: controls.visibility.curves
          ? (cachedCurvesProjected ?? undefined)
          : undefined,
        cities: controls.visibility.cities
          ? (cachedCitiesProjected ?? undefined)
          : undefined,
        activeAnnualGlobals,
        yearIndex,
      };
    },
    getVariantGroups(activeVariants) {
      if (!coreOrchestrator?.getVariantGroups) return [];
      return coreOrchestrator.getVariantGroups().map((def) => ({
        ...def,
        activeGeneratorId: activeVariants?.[def.group] ?? def.activeGeneratorId,
      }));
    },
    async getOrchestratorAsync(profile) {
      await ensureCoreOrchestrator(profile);
      return coreOrchestrator;
    },
    getDagSnapshot: () => coreOrchestrator?.getDagSnapshot?.() ?? null,
    async getDagSnapshotAsync() {
      if (!coreOrchestrator) await ensureCoreOrchestrator("webgl2");
      return coreOrchestrator?.getDagSnapshot?.() ?? null;
    },
    getCachedExportData: () => ({
      countries: cachedCountriesProjected,
      cones: cachedConesProjected,
      corridors: cachedCorridorsProjected,
      curvesEcef: cachedCurvesEcef,
    }),
    dispose() {
      void coreOrchestrator?.dispose();
      coreOrchestrator = null;
    },
  };
}
