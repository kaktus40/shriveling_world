/**
 * @module src/compute/generators/cone-flat-junction/gpu-runner
 * GPU-first executor for `cone-flat-junction` (Piste A, `REQ-GEN-030`) and
 * `cone-flat-junction-dual-ring` (Piste B, `REQ-GEN-031`) supporting WebGPU
 * compute (`webgpu.wgsl`) and WebGL2 MRT (`webgl2.frag`), with CPU fallback.
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  type ConeFlatJunctionDualRingInput,
  type ConeFlatJunctionDualRingResult,
  computeConeFlatJunctionDualRing,
} from "../cone-flat-junction-dual-ring/generator.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";
import {
  type ConeFlatJunctionInput,
  type ConeFlatJunctionResult,
  computeConeFlatJunction,
} from "./generator.js";
import {
  createFlatJunctionBackends,
  hasAnyFlatCity,
  packRimAlpha,
} from "./gpu-backends.js";

export interface GpuFlatJunctionRunner {
  runPisteA(
    profile: ComputeProfile,
    input: ConeFlatJunctionInput,
  ): Promise<ConeFlatJunctionResult>;
  runPisteB(
    profile: ComputeProfile,
    input: ConeFlatJunctionDualRingInput,
  ): Promise<ConeFlatJunctionDualRingResult>;
  dispose(): void;
}

/** Creates a reusable GPU runner for Piste A & Piste B flat-junction kernels. */
export function createGpuFlatJunctionRunner(
  gpuFramework?: GpuFrameworkService,
): GpuFlatJunctionRunner {
  const backends = createFlatJunctionBackends(gpuFramework);

  async function dispatchGpu(
    mode: "pisteA" | "pisteB",
    profile: ComputeProfile,
    cityNedToEcef: Float32Array | Float64Array,
    coneAlphaByRay: Float32Array,
    coneFinalEcef: Float32Array,
    knnSelectedBySector: Int32Array,
    C: number,
    N: number,
    limit: number,
  ): Promise<{ out0: Float32Array; out1: Float32Array } | null> {
    const rimAlpha = packRimAlpha(coneFinalEcef, coneAlphaByRay, C, N);
    if (profile === "webgpu") {
      const gpuOut = await backends.runWebGpu(
        mode,
        cityNedToEcef,
        coneAlphaByRay,
        knnSelectedBySector,
        rimAlpha,
        C,
        N,
      );
      if (gpuOut) return gpuOut;
    }
    return backends.runWebGl2(
      mode,
      cityNedToEcef,
      rimAlpha,
      knnSelectedBySector,
      C,
      N,
      limit,
    );
  }

  return {
    async runPisteA(profile, input) {
      const C = input.cityCount;
      const N = input.azimuthSampleCount;
      if (
        C === 0 ||
        N === 0 ||
        input.kSelectedNeighbor <= 0 ||
        !hasAnyFlatCity(input.coneAlphaByRay, C, N)
      ) {
        return computeConeFlatJunction(input);
      }

      const limit = Math.min(input.neighborLimit, input.kSelectedNeighbor);
      const res = await dispatchGpu(
        "pisteA",
        profile,
        input.cityNedToEcef,
        input.coneAlphaByRay,
        input.coneFinalEcef,
        input.knnSelectedBySector,
        C,
        N,
        limit,
      );
      if (!res) return computeConeFlatJunction(input);

      const { out0: valleyBuf, out1: ridgeBuf } = res;
      const outEcef = new Float32Array(input.coneFinalEcef);
      const stripPositions: number[] = [];
      const stripIndices: number[] = [];
      let foldApplied = false;

      for (let c = 0; c < C; c += 1) {
        let cityHasFold = false;
        for (let r = 0; r < N; r += 1) {
          if (ridgeBuf[(c * N + r) * 4 + 3] > 1e-4) {
            cityHasFold = true;
            foldApplied = true;
            const src = (c * N + r) * 4;
            outEcef[src + 0] = valleyBuf[src + 0];
            outEcef[src + 1] = valleyBuf[src + 1];
            outEcef[src + 2] = valleyBuf[src + 2];
            outEcef[src + 3] = 1;
          }
        }
        if (!cityHasFold) continue;
        const baseVert = stripPositions.length / 3;
        for (let r = 0; r < N; r += 1) {
          const src = (c * N + r) * 4;
          stripPositions.push(
            valleyBuf[src + 0],
            valleyBuf[src + 1],
            valleyBuf[src + 2],
            ridgeBuf[src + 0],
            ridgeBuf[src + 1],
            ridgeBuf[src + 2],
          );
        }
        for (let r = 0; r < N; r += 1) {
          const rNext = (r + 1) % N;
          if (
            ridgeBuf[(c * N + r) * 4 + 3] <= 1e-4 &&
            ridgeBuf[(c * N + rNext) * 4 + 3] <= 1e-4
          ) {
            continue;
          }
          const v0 = baseVert + r * 2;
          const v1 = baseVert + rNext * 2;
          stripIndices.push(v0, v0 + 1, v1 + 1, v0, v1 + 1, v1);
        }
      }

      return {
        coneFinalEcef: outEcef,
        junctionPositionsEcef: new Float32Array(stripPositions),
        junctionIndices: new Uint32Array(stripIndices),
        foldApplied,
      };
    },

    async runPisteB(profile, input) {
      const C = input.cityCount;
      const N = input.azimuthSampleCount;
      if (
        C === 0 ||
        N === 0 ||
        input.kSelectedNeighbor <= 0 ||
        !hasAnyFlatCity(input.coneAlphaByRay, C, N)
      ) {
        return computeConeFlatJunctionDualRing({
          ...input,
          earthRadiusMeters: input.earthRadiusMeters ?? EARTH_RADIUS_METERS,
        });
      }

      const limit = Math.min(input.neighborLimit, input.kSelectedNeighbor);
      const res = await dispatchGpu(
        "pisteB",
        profile,
        input.cityNedToEcef,
        input.coneAlphaByRay,
        input.coneFinalEcef,
        input.knnSelectedBySector,
        C,
        N,
        limit,
      );
      if (!res) return computeConeFlatJunctionDualRing(input);

      const { out0: midBuf, out1: outBuf } = res;
      const strideVerts = 2 * N + 1;
      const positionsEcef = new Float32Array(C * strideVerts * 3);
      const uvs = new Float32Array(C * strideVerts * 2);
      const modeIndexByVertex = new Uint8Array(C * strideVerts);
      const indexBuffer = new Uint32Array(C * N * 3 * 3);
      let idxWrite = 0;

      const twoPi = Math.PI * 2;
      for (let c = 0; c < C; c += 1) {
        const dstBase = c * strideVerts;
        const ax = input.cityNedToEcef[c * 16 + 12];
        const ay = input.cityNedToEcef[c * 16 + 13];
        const az = input.cityNedToEcef[c * 16 + 14];
        const aLen = Math.hypot(ax, ay, az) || 1;
        const aLon = Math.atan2(ay, ax);
        const aLat = Math.asin(Math.max(-1, Math.min(1, az / aLen)));
        positionsEcef[dstBase * 3 + 0] = ax;
        positionsEcef[dstBase * 3 + 1] = ay;
        positionsEcef[dstBase * 3 + 2] = az;
        uvs[dstBase * 2 + 0] = 0.5 + aLon / twoPi;
        uvs[dstBase * 2 + 1] = 0.5 - aLat / Math.PI;
        modeIndexByVertex[dstBase] = 255;

        for (let r = 0; r < N; r += 1) {
          const src = (c * N + r) * 4;
          const midVert = dstBase + 1 + r;
          const outVert = dstBase + 1 + N + r;
          positionsEcef[midVert * 3 + 0] = midBuf[src + 0];
          positionsEcef[midVert * 3 + 1] = midBuf[src + 1];
          positionsEcef[midVert * 3 + 2] = midBuf[src + 2];
          positionsEcef[outVert * 3 + 0] = outBuf[src + 0];
          positionsEcef[outVert * 3 + 1] = outBuf[src + 1];
          positionsEcef[outVert * 3 + 2] = outBuf[src + 2];

          const srcRim = c * N + r;
          const u = input.coneUvs[srcRim * 2 + 0];
          const v = input.coneUvs[srcRim * 2 + 1];
          uvs[midVert * 2 + 0] = u;
          uvs[midVert * 2 + 1] = v * 0.5;
          uvs[outVert * 2 + 0] = u;
          uvs[outVert * 2 + 1] = v;
          const modeIdx = input.coneModeIndexByRay[c * N + r] ?? 255;
          modeIndexByVertex[midVert] = modeIdx;
          modeIndexByVertex[outVert] = modeIdx;
        }

        for (let r = 0; r < N; r += 1) {
          const rNext = (r + 1) % N;
          const m0 = dstBase + 1 + r;
          const m1 = dstBase + 1 + rNext;
          const o0 = dstBase + 1 + N + r;
          const o1 = dstBase + 1 + N + rNext;
          indexBuffer[idxWrite++] = dstBase;
          indexBuffer[idxWrite++] = m0;
          indexBuffer[idxWrite++] = m1;
          indexBuffer[idxWrite++] = m0;
          indexBuffer[idxWrite++] = o0;
          indexBuffer[idxWrite++] = o1;
          indexBuffer[idxWrite++] = m0;
          indexBuffer[idxWrite++] = o1;
          indexBuffer[idxWrite++] = m1;
        }
      }

      return {
        positionsEcef,
        uvs,
        modeIndexByVertex,
        indexBuffer,
        foldApplied: true,
      };
    },

    dispose() {
      backends.dispose();
    },
  };
}
