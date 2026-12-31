/**
 * @module tests/orchestrator/pipeline-orchestrator-integration
 * Unit tests for `browser-core.ts`, `dataset-pipeline.ts`, and
 * `on-demand-pipeline.ts` routing generator execution through `CoreOrchestrator`.
 */

import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { PreparedDataset } from "../../src/core/data/preparation.js";
import {
  buildPreparedGpuSceneCache,
  syncDatasetCacheToOrchestrator,
} from "../../src/core/orchestrator/dataset-pipeline.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";
import { createOnDemandViewportPipeline } from "../../src/core/orchestrator/on-demand-pipeline.js";
import { createUiShellStore } from "../../src/ui/shell-state.js";

function makeTinyPreparedDataset(): PreparedDataset {
  return {
    cityCodes: new Int32Array([1, 2, 3]),
    cityNames: ["Paris", "Lyon", "Marseille"],
    cityLonLatRadians: new Float32Array([
      0.041, 0.852, 0.084, 0.798, 0.094, 0.755,
    ]),
    modeCodes: new Int32Array([0, 1]),
    modeNames: ["Road", "Rail"],
    modeTerrestrialFlags: new Uint8Array([1, 1]),
    roadDenseIndex: 0,
    yearSpan: { firstYear: 2000, lastYear: 2001, yearCount: 2 },
    edgeOriginIndexes: new Uint32Array([0, 1]),
    edgeDestIndexes: new Uint32Array([1, 2]),
    edgeModeDenseIndexes: new Uint8Array([1, 1]),
    edgeYearBegins: new Int32Array([2000, 2000]),
    edgeYearEnds: new Int32Array([2001, 2001]),
    modeSpeedSeries: new Map([
      [
        0,
        [
          { year: 2000, speedKph: 60 },
          { year: 2001, speedKph: 65 },
        ],
      ],
      [
        1,
        [
          { year: 2000, speedKph: 200 },
          { year: 2001, speedKph: 220 },
        ],
      ],
    ]),
    cityIndexByCode: new Map([
      [1, 0],
      [2, 1],
      [3, 2],
    ]),
    modeDenseIndexByCode: new Map([
      [0, 0],
      [1, 1],
    ]),
    retainedRawCsvBytes: 0,
    validationWarnings: [],
  };
}

function makeMockCore() {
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
  return createShrivelingCore({
    webgpuDevice: mockDevice as unknown as GPUDevice,
  });
}

describe("REQ-ORCH / LOT-4: dataset-pipeline & on-demand-pipeline via CoreOrchestrator", () => {
  it("syncDatasetCacheToOrchestrator seeds dataset-scope payloads into CoreOrchestrator", async () => {
    const core = makeMockCore();
    const orchestrator = await core.createOrchestrator({
      profile: "webgpu",
      mode: "test",
      generators: readdirSync("src/compute/generators"),
      sceneContext: { renderer: "three", scene: {} },
    });

    const prepared = makeTinyPreparedDataset();
    const dummyGeoJson = { type: "FeatureCollection", features: [] };
    const cache = await buildPreparedGpuSceneCache(
      orchestrator,
      prepared,
      dummyGeoJson,
      () => ({
        countryInputVertices: new Float32Array([0.04, 0.85, 0, 1]),
        vertexCount: 1,
        indices: new Uint32Array([0]),
        uvs: new Float32Array([0, 0]),
      }),
    );

    syncDatasetCacheToOrchestrator(cache, orchestrator);
    expect(orchestrator.getResourcePayload?.("cityNedToEcef")).toBe(
      cache.cityNedToEcef,
    );
    expect(orchestrator.getResourcePayload?.("coneLengthMeters")).toBe(
      cache.knnBase.coneLengthMeters,
    );
    expect(orchestrator.getResourcePayload?.("annualGlobals")).toBe(
      cache.speedTable.annualGlobals,
    );
    expect(orchestrator.getResourcePayload?.("tPaysRadians")).toBe(
      cache.tPaysInf,
    );

    await orchestrator.dispose();
  });

  it("on-demand-pipeline routes knn-topology-regroup, cone-topology, and country-extrusion through CoreOrchestrator.replayNow", async () => {
    const core = makeMockCore();
    const orchestrator = await core.createOrchestrator({
      profile: "webgpu",
      mode: "test",
      generators: readdirSync("src/compute/generators"),
      sceneContext: { renderer: "three", scene: {} },
    });
    const replaySpy = vi.spyOn(orchestrator, "replayNow");

    const prepared = makeTinyPreparedDataset();
    const dummyGeoJson = { type: "FeatureCollection", features: [] };
    const cache = await buildPreparedGpuSceneCache(
      orchestrator,
      prepared,
      dummyGeoJson,
      () => ({
        countryInputVertices: new Float32Array([0.04, 0.85, 0, 1]),
        vertexCount: 1,
        indices: new Uint32Array([0]),
        uvs: new Float32Array([0, 0]),
      }),
    );

    const pipeline = createOnDemandViewportPipeline({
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
      packUnprojectedCurves: () => new Float32Array(0),
      packTerrestrialArcColors: () => new Float32Array(0),
      filterAerialCurves: () => ({
        count: 0,
        centerlines: new Float32Array(0),
        colors: new Float32Array(0),
      }),
      resolveModeCurveShape: () => "smooth",
      packTubeFromCenterlines: () => ({
        vertices: new Float32Array(0),
        colors: new Float32Array(0),
      }),
      appendEndpointSpheres: () => ({
        vertices: new Float32Array(0),
        colors: new Float32Array(0),
        indices: new Uint32Array(0),
        drawIndexCount: 0,
      }),
    });

    pipeline.setCoreOrchestratorForTest?.(orchestrator);

    const controls = {
      ...createUiShellStore().state.controls,
      year: 2000,
      coneFacetCount: 12,
      coneRestrictionMode: "raw" as const,
      coneShapeMode: "road-only" as const,
      visibility: {
        cones: true,
        countries: true,
        cities: true,
        curves: false,
        labels: false,
      },
    };

    const res = await pipeline.evaluate(cache, controls, "webgl2");
    expect(res.cones).not.toBeNull();
    expect(res.countries).not.toBeNull();

    const executedAll = (
      await Promise.all(replaySpy.mock.results.map((r) => r.value))
    ).flat();
    expect(executedAll).toContain("country-extrusion");
    expect(executedAll).toContain("knn-topology-regroup");
    expect(executedAll).toContain("cone-topology");

    pipeline.dispose();
    await orchestrator.dispose();
  });
});
