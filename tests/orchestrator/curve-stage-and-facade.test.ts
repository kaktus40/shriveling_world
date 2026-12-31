/**
 * @module tests/orchestrator/curve-stage-and-facade
 * Unit tests for `pipeline-curve-stage.ts` and `viewport-facade.ts`.
 */

import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PreparedDataset } from "../../src/core/data/preparation.js";
import {
  buildPreparedGpuSceneCache,
  syncDatasetCacheToOrchestrator,
} from "../../src/core/orchestrator/dataset-pipeline.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";
import type {
  ExtrudedCountryMeshMeta,
  OnDemandPipelineControls,
  OnDemandScenePackers,
} from "../../src/core/orchestrator/on-demand-pipeline.js";
import {
  evaluateCurveAndCorridorStage,
  packProjectedCurvesMesh,
} from "../../src/core/orchestrator/pipeline-curve-stage.js";
import {
  blendEcefPoint,
  packTopologyVerticesToLonLat,
  projectLonLatHeight,
} from "../../src/core/orchestrator/viewport-facade.js";
import { createUiShellStore } from "../../src/ui/shell-state.js";

function makeMixedDataset(): PreparedDataset {
  return {
    cityCodes: new Int32Array([1, 2, 3]),
    cityNames: ["Paris", "Lyon", "Marseille"],
    cityLonLatRadians: new Float32Array([
      0.041, 0.852, 0.084, 0.798, 0.094, 0.755,
    ]),
    cityIndexByCode: new Map([
      [1, 0],
      [2, 1],
      [3, 2],
    ]),
    modeCodes: new Int32Array([0, 1, 2]),
    modeNames: ["Road", "HST", "Aircraft"],
    modeTerrestrialFlags: new Uint8Array([1, 1, 0]),
    modeDenseIndexByCode: new Map([
      [0, 0],
      [1, 1],
      [2, 2],
    ]),
    roadDenseIndex: 0,
    yearSpan: { firstYear: 2000, lastYear: 2001, yearCount: 2 },
    edgeOriginIndexes: new Uint32Array([0, 1]),
    edgeDestIndexes: new Uint32Array([1, 2]),
    edgeModeDenseIndexes: new Uint8Array([1, 2]),
    edgeYearBegins: new Int32Array([2000, 2000]),
    edgeYearEnds: new Int32Array([2001, 2001]),
    modeSpeedSeries: new Map([
      [
        0,
        [
          { year: 2000, speedKph: 60 },
          { year: 2001, speedKph: 60 },
        ],
      ],
      [
        1,
        [
          { year: 2000, speedKph: 250 },
          { year: 2001, speedKph: 300 },
        ],
      ],
      [
        2,
        [
          { year: 2000, speedKph: 800 },
          { year: 2001, speedKph: 850 },
        ],
      ],
    ]),
    retainedRawCsvBytes: 0,
    validationWarnings: [],
  };
}

function makePackers(): OnDemandScenePackers<
  OnDemandPipelineControls,
  {
    knnMasked: Int32Array | null;
    countryUnprojected: Float32Array | null;
    coneUnprojected: Float32Array | null;
    curveUnprojected: Float32Array | null;
  }
> {
  return {
    scratch: {
      knnMasked: null,
      countryUnprojected: null,
      coneUnprojected: null,
      curveUnprojected: null,
    },
    maskKnnForKMax: (knn, _c, _l, _k, scratch) => ({ knn, scratch }),
    packUnprojectedCountries: (_n, verts) => verts,
    packUnprojectedCones: (_c, _n, _m, ecef) => ecef,
    packUnprojectedConeUvs: (_c, _n, _m, uvs) => uvs,
    packConeColors: (c, n) => new Float32Array(c * n * 4),
    packStitchedConeColors: () => new Float32Array(0),
    packUnprojectedCurves: (_m, active, pts, centerlines) =>
      centerlines.subarray(0, active * pts * 3),
    packTerrestrialArcColors: (active, pts) =>
      new Float32Array(active * pts * 3).fill(1),
    filterAerialCurves: (centerlines, _h, _yc, _yi, count, pts) => ({
      count,
      centerlines: centerlines.subarray(0, count * pts * 4),
      colors: new Float32Array(count * pts * 3).fill(1),
    }),
    resolveModeCurveShape: (_p, _m, controls) => controls.curveShape,
    packTubeFromCenterlines: (centerlines, colors, active, pts, segs) => ({
      vertices: new Float32Array(active * pts * segs * 3).fill(
        centerlines[0] ?? 0,
      ),
      colors: new Float32Array(active * pts * segs * 4).fill(colors[0] ?? 1),
    }),
    appendEndpointSpheres: (verts, colors, idx, idxCount) => ({
      vertices: verts,
      colors,
      indices: idx,
      drawIndexCount: idxCount,
    }),
  };
}

describe("REQ-ORCH / LOT-4: pipeline-curve-stage & viewport-facade", () => {
  it("viewport-facade exposes projection and topology packing helpers", () => {
    const [x, y, z] = projectLonLatHeight(
      0,
      0,
      0,
      "equirectangular",
      6_371_000,
    );
    expect(x).toBe(0);
    expect(y).toBe(0);
    expect(z).toBe(0);

    const blended = blendEcefPoint(
      6_371_000,
      0,
      0,
      { start: "globe", end: "equirectangular", percent: 50 },
      6_371_000,
    );
    expect(blended.length).toBe(3);

    const packed = packTopologyVerticesToLonLat(
      new Float64Array([6_371_000, 0, 0]),
    );
    expect(packed.length).toBe(4);
  });

  it("evaluateCurveAndCorridorStage and packProjectedCurvesMesh handle polyline and tube modes", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createBindGroup: () => ({}),
      createBuffer: ({ size }: { size: number }) => ({
        destroy: () => {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(size),
        unmap: () => {},
      }),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createCommandEncoder: () => ({
        beginComputePass: () => ({
          setPipeline: () => {},
          setBindGroup: () => {},
          dispatchWorkgroups: () => {},
          end: () => {},
        }),
        copyBufferToBuffer: () => {},
        finish: () => ({}),
      }),
      queue: { writeBuffer: () => {}, submit: () => {} },
    };
    const core = createShrivelingCore({
      webgpuDevice: mockDevice as unknown as GPUDevice,
    });
    const orch = await core.createOrchestrator({
      profile: "webgpu",
      mode: "test",
      generators: readdirSync("src/compute/generators"),
      sceneContext: { renderer: "three", scene: {} },
    });

    const prepared = makeMixedDataset();
    const cache = await buildPreparedGpuSceneCache<ExtrudedCountryMeshMeta>(
      orch,
      prepared,
      null,
      () => ({
        countryInputVertices: new Float32Array(0),
        vertexCount: 0,
        indices: new Uint32Array(0),
        uvs: new Float32Array(0),
      }),
    );
    syncDatasetCacheToOrchestrator(cache, orch);
    const packers = makePackers();
    const baseControls = createUiShellStore().state.controls;

    const polyControls: OnDemandPipelineControls = {
      ...baseControls,
      year: 2000,
      arcThickness: 1,
      showTerrestrialArcs: true,
      coneShapeMode: "deformed",
      visibility: { ...baseControls.visibility, curves: true },
    };

    const polyStage = await evaluateCurveAndCorridorStage({
      cache,
      controls: polyControls,
      packers,
      activeCityMatrices: cache.cityNedToEcef,
      activeAnnualGlobals: cache.speedTable.annualGlobals,
      activeModeAlpha: cache.speedTable.modeAlpha,
      yearIndex: 0,
      curvePoints: 8,
      facetCount: 24,
      coreOrchestrator: orch,
    });
    expect(polyStage.curvesEcef.activeCurveCount).toBeGreaterThan(0);
    if (polyStage.corridorsProjected) {
      expect(polyStage.corridorsProjected.gpuProjected).toBe(true);
    }

    const polyMesh = packProjectedCurvesMesh({
      curvesEcef: polyStage.curvesEcef,
      curveColors: polyStage.curveColors,
      controls: polyControls,
      packers,
      facetCount: 24,
    });
    expect(polyMesh.gpuProjected).toBe(true);
    expect(polyMesh.vertices.length).toBeGreaterThan(0);

    const tubeControls: OnDemandPipelineControls = {
      ...polyControls,
      arcThickness: 4,
    };
    const tubeStage = await evaluateCurveAndCorridorStage({
      cache,
      controls: tubeControls,
      packers,
      activeCityMatrices: cache.cityNedToEcef,
      activeAnnualGlobals: cache.speedTable.annualGlobals,
      activeModeAlpha: cache.speedTable.modeAlpha,
      yearIndex: 0,
      curvePoints: 8,
      facetCount: 24,
      coreOrchestrator: orch,
    });
    const tubeMesh = packProjectedCurvesMesh({
      curvesEcef: tubeStage.curvesEcef,
      curveColors: tubeStage.curveColors,
      controls: tubeControls,
      packers,
      facetCount: 24,
    });
    expect(tubeMesh.vertices.length).toBeGreaterThan(polyMesh.vertices.length);
    await orch.dispose();
  });
});
