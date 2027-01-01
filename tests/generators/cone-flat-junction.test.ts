/**
 * @module tests/generators/cone-flat-junction.test
 * Unit tests for `REQ-GEN-030` (`cone-flat-junction`):
 * GTS-compatible V-fold junction between a flat HST cone (`alpha ≈ 0`) and a
 * steep neighbor cone (`alpha > 0`), descending to d/4 and returning to 0 at d/2.
 */

import { describe, expect, it, vi } from "vitest";
import { computeConeFlatJunction } from "../../src/compute/generators/cone-flat-junction/generator.js";
import { createGpuFlatJunctionRunner } from "../../src/compute/generators/cone-flat-junction/gpu-runner.js";
import { createGenerator as createFlatJunctionGenerator } from "../../src/compute/generators/cone-flat-junction/index.js";
import { computeConeGeometry } from "../../src/compute/generators/cone-geometry/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-030: cone-flat-junction", () => {
  it("folds steep neighbor cone back up to altitude 0 at midpoint toward a flat 0-deg HST cone while keeping outer side regular", () => {
    const degToRad = Math.PI / 180;
    // City 0: flat HST cone (alpha = 0), City 1: steep Road cone (alpha = 45 deg), 2 deg east
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 2 * degToRad, 0]),
      EARTH_RADIUS_METERS,
    );
    const N = 24;
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices,
      annualGlobals: new Float32Array([300, 60, Math.PI / 4, 0]),
      modeAlpha: new Float32Array([Math.PI / 4, 0]),
      modeCount: 2,
      yearIndex: 0,
      year: 1994,
      edgeRangesByCity: new Uint32Array([0, 1, 1, 0]),
      terrestrialModeDenseIndexes: new Uint32Array([1]),
      terrestrialYearBegin: new Int32Array([1990]),
      terrestrialYearEnd: new Int32Array([2025]),
      terrestrialAzimuthRadians: new Float32Array([Math.PI / 2]),
      coneLengthMeters: 500_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: N,
      coneShapeMode: "fastest-terrestrial",
    });

    // City 0 is flat (alpha = 0), City 1 is steep (alpha = pi/4)
    expect(raw.coneAlphaByRay[0]).toBeCloseTo(0, 6);
    expect(raw.coneAlphaByRay[N]).toBeCloseTo(Math.PI / 4, 4);

    const geom = computeConeGeometry({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      rawConeRimEcef: raw.rawConeRimEcef,
      coneAlphaByRay: raw.coneAlphaByRay,
      tConesMeters: new Float32Array(2 * N).fill(Number.POSITIVE_INFINITY),
      tPaysRadians: new Float32Array(2 * N).fill(Number.POSITIVE_INFINITY),
      coneRestrictionMode: "raw",
    });

    const beforeRim = new Float32Array(geom.coneFinalEcef);
    const folded = computeConeFlatJunction({
      cityCount: 2,
      azimuthSampleCount: N,
      cityNedToEcef: matrices,
      coneAlphaByRay: raw.coneAlphaByRay,
      coneFinalEcef: geom.coneFinalEcef,
      knnSelectedBySector: new Int32Array([1, 0]),
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    // Flat city 0 remains flat (unchanged) with C * N * 4 stride
    expect(folded.coneFinalEcef.length).toBe(2 * N * 4);
    for (let r = 0; r < N; r += 1) {
      const idx = (0 * N + r) * 4;
      expect(folded.coneFinalEcef[idx + 0]).toBeCloseTo(beforeRim[idx + 0], 1);
      expect(folded.coneFinalEcef[idx + 1]).toBeCloseTo(beforeRim[idx + 1], 1);
      expect(folded.coneFinalEcef[idx + 2]).toBeCloseTo(beforeRim[idx + 2], 1);
      expect(folded.coneFinalEcef[idx + 3]).toBe(1);
    }

    // Steep city 1 ray pointing West (toward city 0, r = 3*N/4 = 18) descends to valley at d/4
    // and the ascending junction strip returns to altitude ~ 0 (radius R) at midpoint d/2
    const westIdx = (1 * N + (3 * N) / 4) * 4;
    const westR = Math.hypot(
      folded.coneFinalEcef[westIdx + 0],
      folded.coneFinalEcef[westIdx + 1],
      folded.coneFinalEcef[westIdx + 2],
    );
    expect(westR).toBeLessThan(EARTH_RADIUS_METERS - 10_000);
    expect(folded.foldApplied).toBe(true);
    expect(folded.junctionIndices.length).toBeGreaterThan(0);
    const westMidIdx = (((3 * N) / 4) * 2 + 1) * 3;
    const westMidR = Math.hypot(
      folded.junctionPositionsEcef[westMidIdx + 0],
      folded.junctionPositionsEcef[westMidIdx + 1],
      folded.junctionPositionsEcef[westMidIdx + 2],
    );
    expect(westMidR).toBeCloseTo(EARTH_RADIUS_METERS, -2);

    // Steep city 1 outer ray pointing East (away from city 0, r = N/4 = 6) stays deep/regular
    const eastIdx = (1 * N + N / 4) * 4;
    const eastR = Math.hypot(
      folded.coneFinalEcef[eastIdx + 0],
      folded.coneFinalEcef[eastIdx + 1],
      folded.coneFinalEcef[eastIdx + 2],
    );
    expect(eastR).toBeLessThan(EARTH_RADIUS_METERS - 10_000);
  });

  it("caches GPUBindGroup and skips redundant city/knn buffer uploads across repeated WebGPU runs", async () => {
    const createBindGroup = vi.fn(() => ({}));
    const writeBuffer = vi.fn();
    const C = 2;
    const N = 4;
    const outFloats = new Float32Array(C * N * 4);
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createBuffer: () => ({
        destroy: () => {},
        mapAsync: async () => {},
        getMappedRange: () => outFloats.buffer,
        unmap: () => {},
      }),
      createBindGroup,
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
      queue: { writeBuffer, submit: () => {} },
    } as unknown as GPUDevice;

    const runner = createGpuFlatJunctionRunner({
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      getWebGpuDevice: async () => mockDevice,
      dispose: () => {},
    });

    const cityNedToEcef = new Float64Array(C * 16);
    const coneAlphaByRay = new Float32Array(C * N);
    const coneFinalEcef = new Float32Array(C * N * 4);
    const knnSelectedBySector = new Int32Array([1, 0]);

    await runner.run("webgpu", {
      cityCount: C,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay,
      coneFinalEcef,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
    });
    const bindCallsAfterFirst = createBindGroup.mock.calls.length;
    const writeCallsAfterFirst = writeBuffer.mock.calls.length;

    await runner.run("webgpu", {
      cityCount: C,
      azimuthSampleCount: N,
      cityNedToEcef,
      coneAlphaByRay,
      coneFinalEcef,
      knnSelectedBySector,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
    });

    expect(createBindGroup).toHaveBeenCalledTimes(bindCallsAfterFirst);
    // Only alpha and rimAlpha should be re-uploaded when cityNedToEcef & knnSelectedBySector are unchanged
    expect(
      writeBuffer.mock.calls.length - writeCallsAfterFirst,
    ).toBeLessThanOrEqual(2);
    runner.dispose();
  });

  it("generator run() publishes a Float32Array (not wrapper object) to coneFoldedEcef", async () => {
    const gen = createFlatJunctionGenerator();
    const outputs = new Map<string, unknown>();
    const inputs = new Map<string, unknown>([
      ["cityNedToEcef", new Float64Array(2 * 16)],
      ["coneFinalEcef", new Float32Array(2 * 72 * 4)],
      ["coneAlphaByRay", new Float32Array(2 * 72)],
      ["knnSelectedBySector", new Int32Array([1, 0])],
    ]);
    await gen.init({
      profile: "webgl2",
      mode: "test",
      manifest: gen.manifest,
      gpuFramework: {
        profile: "webgl2",
        compileFromBindingManifest: () => null,
        getWebGpuDevice: async () => null,
        getWebGl2Context: () => null,
        dispose: () => {},
      },
      getResource: (name) => ({
        id: name,
        name,
        version: 1,
        type: "f32",
        byteLength: 0,
        location: "cpu",
      }),
      getInputPayload: (name) => inputs.get(name) as never,
      setOutput: (name, value) => outputs.set(name, value),
      getParameter: () => undefined,
    });
    await gen.run();
    expect(outputs.get("coneFoldedEcef")).toBeInstanceOf(Float32Array);
    await gen.dispose();
  });
});
