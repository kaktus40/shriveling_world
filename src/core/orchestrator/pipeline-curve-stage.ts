/**
 * @module src/core/orchestrator/pipeline-curve-stage
 * Agnostic curve, terrestrial-arc, and corridor-surface stage adapter driven
 * by `CoreOrchestrator.replayNow()` (`LOT-B` / `LOT-23`). Contains zero hardcoded
 * generator imports.
 */

import type { Orchestrator } from "../../contracts/index.js";
import type { PublishedMeshPayload } from "../../scene/adapter.js";
import type { PreparedGpuSceneCache } from "./dataset-pipeline.js";
import type {
  ExtrudedCountryMeshMeta,
  OnDemandPipelineControls,
  OnDemandScenePackers,
} from "./on-demand-pipeline.js";

export interface CachedCurvesEcef {
  readonly activeCurveCount: number;
  readonly pointsPerCurve: number;
  readonly curveCenterlineEcef: Float32Array;
  readonly curveIndexBuffer: Uint32Array;
  readonly curveModeDenseIndexes: Uint32Array;
}

function buildRenderCurveIndices(
  curveCount: number,
  pointsPerCurve: number,
  radialSegments: number,
  useTube: boolean,
): Uint32Array {
  const segs = Math.max(0, pointsPerCurve - 1);
  if (curveCount <= 0 || segs <= 0) return new Uint32Array(0);
  if (!useTube) {
    const out = new Uint32Array(curveCount * segs * 2);
    let ptr = 0;
    for (let c = 0; c < curveCount; c += 1) {
      const base = c * pointsPerCurve;
      for (let s = 0; s < segs; s += 1) {
        out[ptr++] = base + s;
        out[ptr++] = base + s + 1;
      }
    }
    return out;
  }
  const ringVerts = radialSegments;
  const out = new Uint32Array(curveCount * segs * ringVerts * 6);
  let ptr = 0;
  for (let c = 0; c < curveCount; c += 1) {
    const cBase = c * pointsPerCurve * ringVerts;
    for (let s = 0; s < segs; s += 1) {
      const r0 = cBase + s * ringVerts;
      const r1 = cBase + (s + 1) * ringVerts;
      for (let k = 0; k < ringVerts; k += 1) {
        const kn = (k + 1) % ringVerts;
        out[ptr++] = r0 + k;
        out[ptr++] = r1 + k;
        out[ptr++] = r1 + kn;
        out[ptr++] = r0 + k;
        out[ptr++] = r1 + kn;
        out[ptr++] = r0 + kn;
      }
    }
  }
  return out;
}

/** Computes aerial curves, terrestrial arcs, and corridor saddle meshes via `CoreOrchestrator`. */
export async function evaluateCurveAndCorridorStage<
  TControls extends OnDemandPipelineControls,
  TScratch,
>(params: {
  readonly cache: PreparedGpuSceneCache<ExtrudedCountryMeshMeta>;
  readonly controls: TControls;
  readonly packers: OnDemandScenePackers<TControls, TScratch>;
  readonly activeCityMatrices: Float64Array | Float32Array;
  readonly activeAnnualGlobals: Float32Array;
  readonly activeModeAlpha: Float32Array;
  readonly yearIndex: number;
  readonly curvePoints: number;
  readonly facetCount: number;
  readonly coreOrchestrator: Orchestrator | null;
}): Promise<{
  readonly curvesEcef: CachedCurvesEcef;
  readonly curveColors: Float32Array;
  readonly corridorsProjected: PublishedMeshPayload | null;
}> {
  const {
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
  } = params;
  const { prepared, atlas, curveHeights } = cache;
  const useTube = controls.arcThickness > 1;
  const tubeRadialSegments = Math.max(3, Math.round(facetCount / 3));

  const modeIsSmooth = new Uint8Array(prepared.modeCodes.length);
  const modeArcAbove = new Uint8Array(prepared.modeCodes.length);
  for (let m = 0; m < prepared.modeCodes.length; m += 1) {
    if (packers.resolveModeCurveShape(prepared, m, controls) === "smooth") {
      modeIsSmooth[m] = 1;
    }
    const code = prepared.modeCodes[m];
    if (controls.modeArcElevations[code] === "above") {
      modeArcAbove[m] = 1;
    }
  }

  if (coreOrchestrator?.replayNow) {
    coreOrchestrator.setResourcePayload?.("cityNedToEcef", activeCityMatrices);
    coreOrchestrator.setResourcePayload?.("annualGlobals", activeAnnualGlobals);
    coreOrchestrator.setResourcePayload?.("modeAlpha", activeModeAlpha);
    coreOrchestrator.setParameter?.("year", Math.floor(controls.year));
    coreOrchestrator.setParameter?.("yearIndex", yearIndex);
    coreOrchestrator.setParameter?.("pointsPerCurve", curvePoints);
    coreOrchestrator.setParameter?.("curveRenderMode", "polyline");
    coreOrchestrator.setParameter?.("coneShapeMode", controls.coneShapeMode);
    coreOrchestrator.setParameter?.(
      "corridorProfileMode",
      controls.corridorProfileMode,
    );
    coreOrchestrator.setParameter?.(
      "showTerrestrialArcs",
      controls.showTerrestrialArcs,
    );
    coreOrchestrator.setParameter?.("modeIsSmooth", modeIsSmooth);
    coreOrchestrator.setParameter?.("modeArcAbove", modeArcAbove);
    await coreOrchestrator.replayNow([
      "pointsPerCurve",
      "curveRenderMode",
      "year",
      "coneShapeMode",
      "corridorProfileMode",
      "showTerrestrialArcs",
    ]);
  }

  const rawAerialCenter =
    coreOrchestrator?.getResourcePayload?.<Float32Array>(
      "curveCenterlineEcef",
    ) ?? new Float32Array(0);
  const rawAerialCount =
    coreOrchestrator?.getResourcePayload?.<number>("activeCurveCount") ?? 0;

  const aerialFiltered =
    rawAerialCount > 0 && rawAerialCenter.length > 0
      ? packers.filterAerialCurves(
          rawAerialCenter,
          curveHeights.curveHeightByEdgeYear,
          prepared.yearSpan.yearCount,
          yearIndex,
          atlas.curveEdgeCount,
          curvePoints,
          atlas.curveModeDenseIndexes,
          prepared,
          controls,
        )
      : {
          count: 0,
          centerlines: new Float32Array(0),
          colors: new Float32Array(0),
        };

  const rawTerrCenter =
    coreOrchestrator?.getResourcePayload?.<Float32Array>(
      "terrestrialArcCenterlineEcef",
    ) ?? new Float32Array(0);
  const rawTerrModes =
    coreOrchestrator?.getResourcePayload?.<Uint32Array>(
      "terrestrialArcModeDenseIndexes",
    ) ?? new Uint32Array(0);
  const rawTerrCount =
    coreOrchestrator?.getResourcePayload?.<number>(
      "activeTerrestrialArcCount",
    ) ?? 0;

  let terrCount = rawTerrCount;
  let terrCenter = rawTerrCenter;
  let terrModes = rawTerrModes;
  if (rawTerrCount > 0) {
    const keep: number[] = [];
    for (let i = 0; i < rawTerrCount; i += 1) {
      const mIdx = rawTerrModes[i] ?? 255;
      if (
        packers.resolveModeCurveShape(prepared, mIdx, controls) !== "ignore"
      ) {
        keep.push(i);
      }
    }
    if (keep.length !== rawTerrCount) {
      const nextCenter = new Float32Array(keep.length * curvePoints * 4);
      const nextModes = new Uint32Array(keep.length);
      for (let k = 0; k < keep.length; k += 1) {
        const src = keep[k];
        nextModes[k] = rawTerrModes[src];
        nextCenter.set(
          rawTerrCenter.subarray(
            src * curvePoints * 4,
            (src + 1) * curvePoints * 4,
          ),
          k * curvePoints * 4,
        );
      }
      terrCount = keep.length;
      terrCenter = nextCenter;
      terrModes = nextModes;
    }
  }

  let corridorsProjected: PublishedMeshPayload | null = null;
  if (controls.coneShapeMode === "deformed") {
    const corrPos = coreOrchestrator?.getResourcePayload?.<Float32Array>(
      "corridorPositionsEcef",
    );
    const corrIdx = coreOrchestrator?.getResourcePayload?.<Uint32Array>(
      "corridorIndexBuffer",
    );
    if (corrPos && corrIdx && corrPos.length > 0 && corrIdx.length > 0) {
      corridorsProjected = {
        vertices: corrPos,
        indices: corrIdx,
        gpuProjected: true,
      };
    }
  }

  const visTerrCount = controls.showTerrestrialArcs ? terrCount : 0;
  const terrColors =
    visTerrCount > 0
      ? packers.packTerrestrialArcColors(
          visTerrCount,
          curvePoints,
          terrModes,
          prepared,
          controls,
        )
      : new Float32Array(0);

  const totalActive = aerialFiltered.count + visTerrCount;
  const combinedCenterlines = new Float32Array(totalActive * curvePoints * 4);
  const combinedColors = new Float32Array(totalActive * curvePoints * 3);
  const aerialFloats4 = aerialFiltered.count * curvePoints * 4;
  const aerialFloats3 = aerialFiltered.count * curvePoints * 3;
  if (aerialFloats4 > 0) {
    combinedCenterlines.set(aerialFiltered.centerlines, 0);
    combinedColors.set(aerialFiltered.colors, 0);
  }
  if (visTerrCount > 0) {
    combinedCenterlines.set(
      terrCenter.subarray(0, visTerrCount * curvePoints * 4),
      aerialFloats4,
    );
    combinedColors.set(terrColors, aerialFloats3);
  }

  return {
    curvesEcef: {
      activeCurveCount: totalActive,
      pointsPerCurve: curvePoints,
      curveCenterlineEcef: combinedCenterlines,
      curveIndexBuffer: buildRenderCurveIndices(
        totalActive,
        curvePoints,
        tubeRadialSegments,
        useTube,
      ),
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
    },
    curveColors: combinedColors,
    corridorsProjected,
  };
}

/** Packs `cachedCurvesEcef` into tube+sphere or polyline mesh payload. */
export function packProjectedCurvesMesh<
  TControls extends OnDemandPipelineControls,
  TScratch,
>(params: {
  readonly curvesEcef: CachedCurvesEcef;
  readonly curveColors: Float32Array;
  readonly controls: TControls;
  readonly packers: OnDemandScenePackers<TControls, TScratch>;
  readonly facetCount: number;
}): PublishedMeshPayload {
  const { curvesEcef, curveColors, controls, packers, facetCount } = params;
  const activeCount = curvesEcef.activeCurveCount;
  const pts = curvesEcef.pointsPerCurve;
  const segs = Math.max(0, pts - 1);
  const useTube = controls.arcThickness > 1;
  const tubeRadialSegments = Math.max(3, Math.round(facetCount / 3));
  if (useTube) {
    const tubeRadius = controls.arcThickness * 100;
    const tube = packers.packTubeFromCenterlines(
      curvesEcef.curveCenterlineEcef,
      curveColors,
      activeCount,
      pts,
      tubeRadialSegments,
      tubeRadius,
    );
    const withSpheres = packers.appendEndpointSpheres(
      tube.vertices,
      tube.colors,
      curvesEcef.curveIndexBuffer,
      activeCount * segs * tubeRadialSegments * 6,
      curvesEcef.curveCenterlineEcef,
      curveColors,
      activeCount,
      pts,
      tubeRadialSegments,
      tubeRadius,
    );
    return {
      vertices: withSpheres.vertices,
      indices: withSpheres.indices,
      colors: withSpheres.colors,
      drawIndexCount: withSpheres.drawIndexCount,
      gpuProjected: true,
      isLineList: false,
    };
  }
  return {
    vertices: packers.packUnprojectedCurves(
      Math.max(1, activeCount),
      activeCount,
      pts,
      curvesEcef.curveCenterlineEcef,
      packers.scratch,
    ),
    indices: curvesEcef.curveIndexBuffer,
    colors: curveColors,
    drawIndexCount: activeCount * segs * 2,
    gpuProjected: true,
    isLineList: true,
  };
}
