/**
 * @module src/compute/generators/raw-cones/gpu-runner
 * Shared GPU resource-publishing runner for `raw-cones` (`REQ-GEN-014`).
 * Computes exact terrestrial/road rim coordinates via `computeRawCones` and
 * uploads `rawConeRimEcef` + `coneAlphaByRay` to shared WebGPU buffers via
 * `gpuFramework.setGpuResource()` when a WebGPU device is active.
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  ensureWebGpuBuffer,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";
import {
  computeRawCones,
  type RawConesInput,
  type RawConesResult,
} from "./generator.js";

const BUF = typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage : null;
const GPU_BUF_STORAGE = BUF ? BUF.STORAGE : 0x0080;
const GPU_BUF_COPY_DST = BUF ? BUF.COPY_DST : 0x0008;
const GPU_BUF_COPY_SRC = BUF ? BUF.COPY_SRC : 0x0004;

export interface GpuRawConesRunner {
  run(profile: ComputeProfile, input: RawConesInput): Promise<RawConesResult>;
  dispose(): void;
}

/**
 * Creates a GPU-island-aware runner for `raw-cones` sharing `gpuFramework`'s
 * `GPUDevice`.
 */
export function createGpuRawConesRunner(
  gpuFramework?: GpuFrameworkService,
): GpuRawConesRunner {
  let rimBuf: GPUBuffer | null = null;
  let rimCap = 0;
  let alphaBuf: GPUBuffer | null = null;
  let alphaCap = 0;

  return {
    async run(
      profile: ComputeProfile,
      input: RawConesInput,
    ): Promise<RawConesResult> {
      const result = computeRawCones(input);
      if (profile === "webgpu" && gpuFramework?.setGpuResource) {
        const device = await resolveSharedWebGpuDevice(gpuFramework);
        if (device) {
          const rimBytes = Math.max(16, result.rawConeRimEcef.byteLength);
          const alphaBytes = Math.max(4, result.coneAlphaByRay.byteLength);
          const rimRes = ensureWebGpuBuffer(
            device,
            rimBuf,
            rimCap,
            rimBytes,
            GPU_BUF_STORAGE | GPU_BUF_COPY_DST | GPU_BUF_COPY_SRC,
          );
          rimBuf = rimRes.buffer;
          rimCap = rimRes.capacity;
          device.queue.writeBuffer(
            rimBuf,
            0,
            result.rawConeRimEcef.buffer,
            result.rawConeRimEcef.byteOffset,
            result.rawConeRimEcef.byteLength,
          );

          const alphaRes = ensureWebGpuBuffer(
            device,
            alphaBuf,
            alphaCap,
            alphaBytes,
            GPU_BUF_STORAGE | GPU_BUF_COPY_DST | GPU_BUF_COPY_SRC,
          );
          alphaBuf = alphaRes.buffer;
          alphaCap = alphaRes.capacity;
          device.queue.writeBuffer(
            alphaBuf,
            0,
            result.coneAlphaByRay.buffer,
            result.coneAlphaByRay.byteOffset,
            result.coneAlphaByRay.byteLength,
          );

          gpuFramework.setGpuResource("rawConeRimEcef", {
            gpuBuffer: rimBuf,
            byteLength: result.rawConeRimEcef.byteLength,
          });
          gpuFramework.setGpuResource("coneAlphaByRay", {
            gpuBuffer: alphaBuf,
            byteLength: result.coneAlphaByRay.byteLength,
          });
        }
      }
      return result;
    },
    dispose(): void {
      rimBuf?.destroy();
      rimBuf = null;
      rimCap = 0;
      alphaBuf?.destroy();
      alphaBuf = null;
      alphaCap = 0;
    },
  };
}
