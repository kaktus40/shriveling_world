/**
 * @module src/core/orchestrator/pipeline-cone-stage
 * Agnostic cone-stage adapter reading `CoreOrchestrator` published outputs
 * after DAG replay (`executeReplaySubgraph` / `planGpuIslands`) and packing
 * `PublishedMeshPayload` for Babylon.js / Three.js (`LOT-B`).
 * Contains zero hardcoded generator names or manual GPU island calls.
 */

import {
  EARTH_RADIUS_METERS,
  type Orchestrator,
} from "../../contracts/index.js";
import type { PublishedMeshPayload } from "../../scene/adapter.js";
import type { PreparedGpuSceneCache } from "./dataset-pipeline.js";
import type {
  ExtrudedCountryMeshMeta,
  OnDemandPipelineControls,
  OnDemandScenePackers,
} from "./on-demand-pipeline.js";
import { syncVariantSelectionsToOrchestrator } from "./pipeline-anamorphosis-stage.js";

export interface CachedConesEcef {
  readonly coneFinalEcef: Float32Array;
  readonly coneUvs: Float32Array;
  readonly coneModeIndexByRay: Uint8Array;
  readonly stitchedPositions?: Float32Array;
  readonly stitchedUvs?: Float32Array;
  readonly stitchedModes?: Uint8Array;
  readonly stitchedIndices?: Uint32Array;
}

interface DualRingPayload {
  readonly positionsEcef: Float32Array;
  readonly uvs: Float32Array;
  readonly modeIndexByVertex: Uint8Array;
  readonly indexBuffer: Uint32Array;
}

/**
 * Evaluates the on-demand cone subgraph strictly through `CoreOrchestrator`
 * (`selectVariant`, `setParameter`, `replayNow`) without hardcoding generator
 * names or manual GPU island boundaries.
 */
export async function evaluateConeStageEcef<
  TControls extends OnDemandPipelineControls,
>(params: {
  readonly cache: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>;
  readonly controls: TControls;
  readonly activeAnnualGlobals: Float32Array;
  readonly activeModeAlpha: Float32Array;
  readonly yearIndex: number;
  readonly facetCount: number;
  readonly coreOrchestrator: Orchestrator | null;
}): Promise<CachedConesEcef> {
  const {
    cache,
    controls,
    activeAnnualGlobals,
    activeModeAlpha,
    yearIndex,
    facetCount,
    coreOrchestrator,
  } = params;
  const { cityCount, knnBase } = cache;

  if (coreOrchestrator?.replayNow) {
    syncVariantSelectionsToOrchestrator(
      coreOrchestrator,
      controls.activeVariants,
    );
    const effectiveConeLengthMeters =
      controls.coneRestrictionMode === "raw"
        ? knnBase.coneLengthMeters
        : Math.max(knnBase.coneLengthMeters, EARTH_RADIUS_METERS * 2);

    coreOrchestrator.setResourcePayload?.("annualGlobals", activeAnnualGlobals);
    coreOrchestrator.setResourcePayload?.("modeAlpha", activeModeAlpha);
    coreOrchestrator.setResourcePayload?.(
      "coneLengthMeters",
      effectiveConeLengthMeters,
    );
    coreOrchestrator.setParameter?.("year", Math.floor(controls.year));
    coreOrchestrator.setParameter?.("yearIndex", yearIndex);
    coreOrchestrator.setParameter?.("attenuationRadians", 0.5);
    coreOrchestrator.setParameter?.("azimuthSampleCount", facetCount);
    coreOrchestrator.setParameter?.("coneFacetCount", facetCount);
    coreOrchestrator.setParameter?.(
      "coneSectorCount",
      controls.coneSectorCount,
    );
    coreOrchestrator.setParameter?.(
      "kSelectedNeighbor",
      Math.max(0, Math.min(knnBase.neighborLimit, controls.kSelectedNeighbor)),
    );
    coreOrchestrator.setParameter?.("coneShapeMode", controls.coneShapeMode);
    coreOrchestrator.setParameter?.(
      "coneRestrictionMode",
      controls.coneRestrictionMode,
    );
    coreOrchestrator.setParameter?.(
      "anamorphosisPercent",
      controls.anamorphosisPercent,
    );
    coreOrchestrator.setParameter?.(
      "ignoreSteeperEngulfed",
      controls.coneShapeMode === "fastest-terrestrial",
    );

    await coreOrchestrator.replayNow([
      "year",
      "coneShapeMode",
      "coneRestrictionMode",
      "coneSectorCount",
      "coneFacetCount",
      "kSelectedNeighbor",
      "anamorphosisPercent",
    ]);

    const coneFinal =
      coreOrchestrator.getResourcePayload?.<Float32Array>("coneFoldedEcef") ??
      coreOrchestrator.getResourcePayload?.<Float32Array>("coneFinalEcef") ??
      new Float32Array(cityCount * facetCount * 4);
    const coneUvs =
      coreOrchestrator.getResourcePayload?.<Float32Array>("coneUvs") ??
      new Float32Array(cityCount * (facetCount + 1) * 2);
    const coneModeIndexByRay =
      coreOrchestrator.getResourcePayload?.<Uint8Array>("coneModeIndexByRay") ??
      new Uint8Array(cityCount * facetCount);

    const dualRing =
      controls.coneShapeMode === "fastest-terrestrial"
        ? coreOrchestrator.getResourcePayload?.<DualRingPayload>(
            "dualRingTopology",
          )
        : undefined;
    const stitchedPositions =
      dualRing?.positionsEcef ??
      coreOrchestrator.getResourcePayload?.<Float32Array>(
        "stitchedConePositionsEcef",
      );
    const stitchedIndices =
      dualRing?.indexBuffer ??
      coreOrchestrator.getResourcePayload?.<Uint32Array>(
        "stitchedConeIndexBuffer",
      );

    return {
      coneFinalEcef: coneFinal,
      coneUvs,
      coneModeIndexByRay,
      stitchedPositions,
      stitchedUvs: dualRing?.uvs,
      stitchedModes: dualRing?.modeIndexByVertex,
      stitchedIndices,
    };
  }

  return {
    coneFinalEcef: new Float32Array(cityCount * facetCount * 4),
    coneUvs: new Float32Array(cityCount * (facetCount + 1) * 2),
    coneModeIndexByRay: new Uint8Array(cityCount * facetCount),
  };
}

/** Packs `CachedConesEcef` into a renderable `PublishedMeshPayload`. */
export function packProjectedConesMesh<
  TControls extends OnDemandPipelineControls,
  TScratch,
>(params: {
  readonly conesEcef: CachedConesEcef;
  readonly prepared: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>["prepared"];
  readonly controls: TControls;
  readonly packers: OnDemandScenePackers<TControls, TScratch>;
  readonly cityCount: number;
  readonly facetCount: number;
  readonly activeCityMatrices: Float64Array | Float32Array;
  readonly baseConeIndexBuffer: Uint32Array;
}): PublishedMeshPayload {
  const {
    conesEcef,
    prepared,
    controls,
    packers,
    cityCount,
    facetCount,
    activeCityMatrices,
    baseConeIndexBuffer,
  } = params;

  if (
    conesEcef.stitchedPositions &&
    conesEcef.stitchedUvs &&
    conesEcef.stitchedModes &&
    conesEcef.stitchedIndices
  ) {
    return {
      vertices: conesEcef.stitchedPositions,
      indices: conesEcef.stitchedIndices,
      uvs: conesEcef.stitchedUvs,
      colors: packers.packStitchedConeColors(
        conesEcef.stitchedModes,
        prepared,
        controls,
      ),
      entityCount: cityCount,
      gpuProjected: true,
    };
  }

  return {
    vertices: packers.packUnprojectedCones(
      cityCount,
      facetCount,
      activeCityMatrices,
      conesEcef.coneFinalEcef,
      packers.scratch,
    ),
    indices: baseConeIndexBuffer,
    uvs: packers.packUnprojectedConeUvs(
      cityCount,
      facetCount,
      activeCityMatrices,
      conesEcef.coneUvs,
      packers.scratch,
    ),
    colors: packers.packConeColors(
      cityCount,
      facetCount,
      conesEcef.coneModeIndexByRay,
      prepared,
      controls,
      packers.scratch,
    ),
    entityCount: cityCount,
    gpuProjected: true,
  };
}
