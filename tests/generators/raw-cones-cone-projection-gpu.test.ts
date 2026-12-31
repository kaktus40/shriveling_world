/**
 * @module tests/generators/raw-cones-cone-projection-gpu
 * RED/GREEN CPU/GPU parity and GPU-island resource-sharing tests for
 * `raw-cones/gpu-runner.ts` and `cone-projection/gpu-runner.ts` (Lot 5).
 */

import { describe, expect, it, vi } from "vitest";
import { projectConeVertices } from "../../src/compute/generators/cone-projection/generator.js";
import { createGpuConeProjectionRunner } from "../../src/compute/generators/cone-projection/gpu-runner.js";
import coneProjWgsl from "../../src/compute/generators/cone-projection/shaders/webgpu.wgsl?raw";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import { createGpuRawConesRunner } from "../../src/compute/generators/raw-cones/gpu-runner.js";
import { buildStaticCityMatrices } from "../../src/compute/generators/static-city-matrices/generator.js";
import {
  EARTH_RADIUS_METERS,
  type GpuFrameworkService,
  type GpuResidentResource,
} from "../../src/contracts/index.js";
import { PROJECTION_IDS } from "../../src/geometry/projections.js";

describe("REQ-GEN / LOT-5: raw-cones & cone-projection GPU runners", () => {
  it("cone-projection gpu-runner matches CPU oracle for globe->equirectangular and falls back for mercator", async () => {
    const lonLat = new Float32Array([0.04, 0.85, 0.08, 0.8]);
    const cityNedToEcef = buildStaticCityMatrices(lonLat, EARTH_RADIUS_METERS);
    const facetCount = 12;
    const coneFinalEcef = new Float32Array(2 * facetCount * 4);
    for (let i = 0; i < 2 * facetCount; i += 1) {
      const c = Math.floor(i / facetCount);
      coneFinalEcef[i * 4 + 0] = cityNedToEcef[c * 16 + 12] + 1000;
      coneFinalEcef[i * 4 + 1] = cityNedToEcef[c * 16 + 13] + 500;
      coneFinalEcef[i * 4 + 2] = cityNedToEcef[c * 16 + 14] - 200;
      coneFinalEcef[i * 4 + 3] = 1;
    }

    const runner = createGpuConeProjectionRunner();
    const outEq = await runner.run("webgpu", {
      cityCount: 2,
      cityNedToEcef,
      coneFinalEcef,
      azimuthSampleCount: facetCount,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });
    const cpuEq = projectConeVertices({
      cityCount: 2,
      cityNedToEcef,
      coneFinalEcef,
      azimuthSampleCount: facetCount,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });
    expect(outEq.length).toBe(cpuEq.coneVertices.length);
    for (let i = 0; i < outEq.length; i += 1) {
      expect(outEq[i]).toBeCloseTo(cpuEq.coneVertices[i], 1);
    }

    const outMerc = await runner.run("webgpu", {
      cityCount: 2,
      cityNedToEcef,
      coneFinalEcef,
      azimuthSampleCount: facetCount,
      projection: { start: "globe", end: "mercator", percent: 100 },
    });
    const cpuMerc = projectConeVertices({
      cityCount: 2,
      cityNedToEcef,
      coneFinalEcef,
      azimuthSampleCount: facetCount,
      projection: { start: "globe", end: "mercator", percent: 100 },
    });
    expect(Array.from(outMerc)).toEqual(Array.from(cpuMerc.coneVertices));
    runner.dispose();
  });

  it("cone-projection gpu-runner supports and dispatches all 7 PROJECTION_IDS on WebGPU", async () => {
    for (let k = 1; k <= 6; k += 1) {
      expect(coneProjWgsl).toContain(`kind == ${k}u`);
    }

    const dispatchCalls: number[] = [];
    const writeCalls: ArrayBuffer[] = [];
    const mockPass = {
      setPipeline: () => {},
      setBindGroup: () => {},
      dispatchWorkgroups: (n: number) => dispatchCalls.push(n),
      end: () => {},
    };
    const mockEnc = {
      beginComputePass: () => mockPass,
      copyBufferToBuffer: () => {},
      finish: () => ({}),
    };
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createBindGroup: () => ({}),
      createCommandEncoder: () => mockEnc,
      createBuffer: ({ size }: { size: number }) => ({
        destroy: () => {},
        mapAsync: async () => {},
        getMappedRange: () => new ArrayBuffer(size),
        unmap: () => {},
      }),
      queue: {
        writeBuffer: (
          _b: unknown,
          _o: number,
          data: ArrayBuffer | ArrayBufferView,
        ) => {
          if (data instanceof ArrayBuffer && data.byteLength === 32) {
            writeCalls.push(data.slice(0));
          }
        },
        submit: () => {},
      },
    } as unknown as GPUDevice;

    const fw: GpuFrameworkService = {
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      getWebGpuDevice: async () => mockDevice,
      setGpuResource: () => {},
      dispose: () => {},
    };

    const lonLat = new Float32Array([0.04, 0.85]);
    const cityNedToEcef = buildStaticCityMatrices(lonLat, EARTH_RADIUS_METERS);
    const coneFinalEcef = new Float32Array(12 * 4);
    const runner = createGpuConeProjectionRunner(fw);

    for (let i = 0; i < PROJECTION_IDS.length; i += 1) {
      const proj = PROJECTION_IDS[i];
      await runner.run(
        "webgpu",
        {
          cityCount: 1,
          cityNedToEcef,
          coneFinalEcef,
          azimuthSampleCount: 12,
          projection: { start: proj, end: proj, percent: 50 },
        },
        { readback: false },
      );
    }

    expect(dispatchCalls.length).toBe(PROJECTION_IDS.length);
    const encodedKinds = writeCalls.map((ab) => new Uint32Array(ab)[2]);
    expect(encodedKinds).toEqual([0, 1, 2, 3, 4, 5, 6]);
    runner.dispose();
  });

  it("raw-cones gpu-runner publishes rawConeRimEcef and coneAlphaByRay GPU resources when WebGPU device is present", async () => {
    const setGpuResource = vi.fn();
    const gpuResources = new Map<string, GpuResidentResource>();
    const mockDevice = {
      createBuffer: () => ({ destroy: () => {} }),
      queue: { writeBuffer: () => {}, submit: () => {} },
    } as unknown as GPUDevice;

    const fw: GpuFrameworkService = {
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      getWebGpuDevice: async () => mockDevice,
      setGpuResource: (id, res) => {
        gpuResources.set(id, res);
        setGpuResource(id, res);
      },
      getGpuResource: (id) => gpuResources.get(id),
      dispose: () => {},
    };

    const lonLat = new Float32Array([0.04, 0.85]);
    const cityNedToEcef = buildStaticCityMatrices(lonLat, EARTH_RADIUS_METERS);
    const input = {
      cityCount: 1,
      cityNedToEcef,
      annualGlobals: new Float32Array([100, 20, 0.2, 0.5]),
      modeAlpha: new Float32Array([0.2]),
      modeCount: 1,
      yearIndex: 0,
      year: 2000,
      edgeRangesByCity: new Uint32Array([0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 100_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
      coneShapeMode: "road-only" as const,
    };

    const runner = createGpuRawConesRunner(fw);
    const out = await runner.run("webgpu", input);
    const cpu = computeRawCones(input);
    expect(out.rawConeRimEcef.length).toBe(cpu.rawConeRimEcef.length);
    expect(setGpuResource).toHaveBeenCalledWith(
      "rawConeRimEcef",
      expect.anything(),
    );
    expect(setGpuResource).toHaveBeenCalledWith(
      "coneAlphaByRay",
      expect.anything(),
    );
    runner.dispose();
  });
});
