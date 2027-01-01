/**
 * @module src/compute/generators/cone-flat-junction/gpu-runner
 * GPU-first executor for `cone-flat-junction` (Piste A, `REQ-GEN-030`)
 * supporting WebGPU compute (`webgpu.wgsl`) and WebGL2 MRT (`webgl2.frag`), with CPU fallback.
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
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
  run(
    profile: ComputeProfile,
    input: ConeFlatJunctionInput,
  ): Promise<ConeFlatJunctionResult>;
  dispose(): void;
}

/** Creates a reusable GPU runner for the Piste A flat-junction kernel. */
export function createGpuFlatJunctionRunner(
  gpuFramework?: GpuFrameworkService,
): GpuFlatJunctionRunner {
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
        return computeConeFlatJunction({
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
              "pisteA",
              input.cityNedToEcef,
              input.coneAlphaByRay,
              input.knnSelectedBySector,
              rimAlpha,
              C,
              N,
            )
          : null) ??
        (await backends.runWebGl2(
          "pisteA",
          input.cityNedToEcef,
          rimAlpha,
          input.knnSelectedBySector,
          C,
          N,
          limit,
        ));
      if (!res) return computeConeFlatJunction(input);

      const { out0: outEcef, out1: ridgeBuf } = res;
      const stripPositions: number[] = [];
      const stripIndices: number[] = [];
      let foldApplied = false;

      for (let c = 0; c < C; c += 1) {
        let cityHasFold = false;
        for (let r = 0; r < N; r += 1) {
          if (ridgeBuf[(c * N + r) * 4 + 3] > 1e-4) {
            cityHasFold = true;
            break;
          }
        }
        if (!cityHasFold) continue;
        foldApplied = true;
        const baseVert = stripPositions.length / 3;
        for (let r = 0; r < N; r += 1) {
          const idx = (c * N + r) * 4;
          stripPositions.push(
            ridgeBuf[idx + 0],
            ridgeBuf[idx + 1],
            ridgeBuf[idx + 2],
            outEcef[idx + 0],
            outEcef[idx + 1],
            outEcef[idx + 2],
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

    dispose() {
      backends.dispose();
    },
  };
}
