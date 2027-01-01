/**
 * @module src/compute/generators/cone-flat-junction-dual-ring/gpu-runner
 * GPU-first executor for `cone-flat-junction-dual-ring` (Piste B, `REQ-GEN-031`)
 * supporting WebGPU compute (`webgpu.wgsl`) and WebGL2 MRT (`webgl2.frag`), with CPU fallback.
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  createFlatJunctionBackends,
  hasAnyFlatCity,
  packRimAlpha,
} from "../cone-flat-junction/gpu-backends.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";
import {
  type ConeFlatJunctionDualRingInput,
  type ConeFlatJunctionDualRingResult,
  computeConeFlatJunctionDualRing,
} from "./generator.js";

export interface GpuFlatJunctionDualRingRunner {
  run(
    profile: ComputeProfile,
    input: ConeFlatJunctionDualRingInput,
  ): Promise<ConeFlatJunctionDualRingResult>;
  dispose(): void;
}

/** Creates a reusable GPU runner for the Piste B dual-ring flat-junction kernel. */
export function createGpuFlatJunctionDualRingRunner(
  gpuFramework?: GpuFrameworkService,
): GpuFlatJunctionDualRingRunner {
  const backends = createFlatJunctionBackends(gpuFramework);

  return {
    async run(profile, input) {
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
      const rimAlpha = packRimAlpha(
        input.coneFinalEcef,
        input.coneAlphaByRay,
        C,
        N,
      );
      const res =
        (profile === "webgpu"
          ? await backends.runWebGpu(
              "pisteB",
              input.cityNedToEcef,
              input.coneAlphaByRay,
              input.knnSelectedBySector,
              rimAlpha,
              C,
              N,
            )
          : null) ??
        (await backends.runWebGl2(
          "pisteB",
          input.cityNedToEcef,
          rimAlpha,
          input.knnSelectedBySector,
          C,
          N,
          limit,
        ));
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
