/**
 * @module tests/generators/cone-seam-stitch.test
 * Unit tests for `REQ-GEN-026` (`cone-seam-stitch`):
 * inserts exact 3D triple-junction vertices where adjacent cone rays switch
 * target neighbors/borders, eliminating facet chord gaps even at low facet counts.
 */

import { describe, expect, it, vi } from "vitest";
import { computeConeGeometry } from "../../src/compute/generators/cone-geometry/generator.js";
import { computeConeIntersectionsO7 } from "../../src/compute/generators/cone-intersections-o7/generator.js";
import { computeConeSeamStitch } from "../../src/compute/generators/cone-seam-stitch/generator.js";
import { createGpuSeamStitchRunner } from "../../src/compute/generators/cone-seam-stitch/gpu-runner.js";
import { createGenerator as createSeamStitchGenerator } from "../../src/compute/generators/cone-seam-stitch/index.js";
import { buildConeTopology } from "../../src/compute/generators/cone-topology/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-026: cone-seam-stitch", () => {
  it("inserts 3D triple-junction seam vertices at neighbor transitions", () => {
    const N = 24;
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.04, 0, 0.02, 0.035]),
    );
    const cityCount = 3;
    const coneLengthMeters = EARTH_RADIUS_METERS * 0.5;
    const roadAlpha = Math.PI / 4; // 45 deg

    const raw = computeRawCones({
      cityCount,
      cityNedToEcef,
      annualGlobals: new Float32Array([100, 0, roadAlpha, roadAlpha]),
      modeAlpha: new Float32Array([roadAlpha]),
      modeCount: 1,
      yearIndex: 0,
      year: 2010,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: N,
      coneShapeMode: "road-only",
    });

    const knnSelectedBySector = new Int32Array([1, 2, 0, 2, 0, 1]);
    const o7 = computeConeIntersectionsO7({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: N,
    });

    const tPaysRadians = new Float32Array(cityCount * 360).fill(
      Number.POSITIVE_INFINITY,
    );
    const geom = computeConeGeometry({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: o7.tConesMeters,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      azimuthSampleCount: N,
    });
    const topo = buildConeTopology({ cityCount, azimuthSampleCount: N });

    const stitched = computeConeSeamStitch({
      cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      baseIndexBuffer: topo.coneIndexBuffer,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
    });

    const baseVertCount = cityCount * (N + 1);
    expect(stitched.vertexCount).toBeGreaterThan(baseVertCount);
    expect(stitched.indexBuffer.length).toBeGreaterThan(
      topo.coneIndexBuffer.length,
    );
    expect(stitched.positionsEcef.length).toBe(stitched.vertexCount * 3);
    expect(stitched.uvs.length).toBe(stitched.vertexCount * 2);
  });

  it("respects ignoreSteeperEngulfed so shallow cones extend past engulfed steeper cones", () => {
    const N = 16;
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.03, 0]),
    );
    const cityCount = 2;
    const coneLengthMeters = EARTH_RADIUS_METERS * 0.4;
    const shallowA = 0.25;
    const steepA = 1.1;

    const rawConeRimEcef = new Float32Array(cityCount * N * 4);
    const coneAlphaByRay = new Float32Array(cityCount * N);
    const coneModeIndexByRay = new Uint8Array(cityCount * N);
    for (let c = 0; c < cityCount; c += 1) {
      const a = c === 0 ? shallowA : steepA;
      const mBase = c * 16;
      for (let i = 0; i < N; i += 1) {
        const theta = (Math.PI * 2 * i) / N;
        const ray = c * N + i;
        coneAlphaByRay[ray] = a;
        const vx = coneLengthMeters * Math.cos(a) * Math.cos(theta);
        const vy = coneLengthMeters * Math.cos(a) * Math.sin(theta);
        const vz = coneLengthMeters * Math.sin(a);
        rawConeRimEcef[ray * 4 + 0] =
          cityNedToEcef[mBase + 0] * vx +
          cityNedToEcef[mBase + 4] * vy +
          cityNedToEcef[mBase + 8] * vz +
          cityNedToEcef[mBase + 12];
        rawConeRimEcef[ray * 4 + 1] =
          cityNedToEcef[mBase + 1] * vx +
          cityNedToEcef[mBase + 5] * vy +
          cityNedToEcef[mBase + 9] * vz +
          cityNedToEcef[mBase + 13];
        rawConeRimEcef[ray * 4 + 2] =
          cityNedToEcef[mBase + 2] * vx +
          cityNedToEcef[mBase + 6] * vy +
          cityNedToEcef[mBase + 10] * vz +
          cityNedToEcef[mBase + 14];
        rawConeRimEcef[ray * 4 + 3] = 1;
      }
    }

    const knnSelectedBySector = new Int32Array([1, 0]);
    const o7 = computeConeIntersectionsO7({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: N,
      coneAlphaByRay,
      ignoreSteeperEngulfed: true,
    });
    // City 0 (shallow) must NOT be clipped by City 1 (steeper engulfed)
    expect(o7.tConesMeters[0]).toBe(Number.POSITIVE_INFINITY);

    const tPaysRadians = new Float32Array(cityCount * 360).fill(
      Number.POSITIVE_INFINITY,
    );
    const geom = computeConeGeometry({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef,
      coneAlphaByRay,
      tConesMeters: o7.tConesMeters,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      azimuthSampleCount: N,
    });
    const topo = buildConeTopology({ cityCount, azimuthSampleCount: N });

    const stitched = computeConeSeamStitch({
      cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef,
      coneAlphaByRay,
      coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      baseIndexBuffer: topo.coneIndexBuffer,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      ignoreSteeperEngulfed: true,
    });
    // No seam vertices should be inserted for City 0 against engulfed City 1
    // (City 1 still gets clipped by City 0 at full ring, so no targetId switches on City 0)
    expect(stitched.vertexCount).toBe(cityCount * (N + 1));

    // When upstream coneHitTargetIds is supplied, seam stitching reuses it directly
    const hitIds = new Int32Array(cityCount * N).fill(-1);
    const stitchedFast = computeConeSeamStitch({
      cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: rawConeRimEcef,
      coneAlphaByRay,
      coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      baseIndexBuffer: topo.coneIndexBuffer,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      coneHitTargetIds: hitIds,
    });
    expect(stitchedFast.vertexCount).toBe(cityCount * (N + 1));
  });

  it("declares hybrid GPU/CPU kind and runs GPU runner with CPU parity and WebGPU pipeline caching", async () => {
    const gen = createSeamStitchGenerator();
    expect(gen.manifest.kind).toBe("hybrid");

    const N = 24;
    const cityNedToEcef = buildStaticCityMatrices(
      new Float32Array([0, 0, 0.04, 0, 0.02, 0.035]),
    );
    const cityCount = 3;
    const coneLengthMeters = EARTH_RADIUS_METERS * 0.5;
    const roadAlpha = Math.PI / 4;
    const raw = computeRawCones({
      cityCount,
      cityNedToEcef,
      annualGlobals: new Float32Array([100, 0, roadAlpha, roadAlpha]),
      modeAlpha: new Float32Array([roadAlpha]),
      modeCount: 1,
      yearIndex: 0,
      year: 2010,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: N,
      coneShapeMode: "road-only",
    });
    const knnSelectedBySector = new Int32Array([1, 2, 0, 2, 0, 1]);
    const o7 = computeConeIntersectionsO7({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      azimuthSampleCount: N,
    });
    const tPaysRadians = new Float32Array(cityCount * 360).fill(
      Number.POSITIVE_INFINITY,
    );
    const geom = computeConeGeometry({
      cityCount,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: o7.tConesMeters,
      tPaysRadians,
      coneRestrictionMode: "cones-only",
      azimuthSampleCount: N,
    });
    const topo = buildConeTopology({ cityCount, azimuthSampleCount: N });
    const stitchInput = {
      cityCount,
      azimuthSampleCount: N,
      cityNedToEcef,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneModeIndexByRay: raw.coneModeIndexByRay,
      coneFinalEcef: geom.coneFinalEcef,
      coneUvs: geom.coneUvs,
      baseIndexBuffer: topo.coneIndexBuffer,
      knnSelectedBySector,
      neighborLimit: 2,
      kSelectedNeighbor: 2,
      tPaysRadians,
      coneRestrictionMode: "cones-only" as const,
    };

    const cpuOracle = computeConeSeamStitch(stitchInput);
    const fallbackRunner = createGpuSeamStitchRunner();
    const fallbackOut = await fallbackRunner.run("webgl2", stitchInput);
    expect(fallbackOut.vertexCount).toBe(cpuOracle.vertexCount);
    expect(fallbackOut.indexBuffer.length).toBe(cpuOracle.indexBuffer.length);
    fallbackRunner.dispose();

    const createComputePipeline = vi.fn(() => ({
      getBindGroupLayout: () => ({}),
    }));
    const createBindGroup = vi.fn(() => ({}));
    const mockBuf = () => ({
      getMappedRange: () => new ArrayBuffer(cityCount * N * 16),
      mapAsync: async () => {},
      unmap: () => {},
      destroy: () => {},
    });
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline,
      createBindGroup,
      createBuffer: () => mockBuf(),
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
      queue: { writeBuffer: vi.fn(), submit: vi.fn() },
    } as unknown as GPUDevice;
    const gpuRunner = createGpuSeamStitchRunner({
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      getWebGpuDevice: async () => mockDevice,
      getWebGl2Context: () => null,
      dispose: () => {},
    });
    const gpuOut = await gpuRunner.run("webgpu", stitchInput);
    expect(gpuOut.positionsEcef).toBeInstanceOf(Float32Array);
    expect(createComputePipeline).toHaveBeenCalledTimes(2);
    gpuRunner.dispose();
  });
});
