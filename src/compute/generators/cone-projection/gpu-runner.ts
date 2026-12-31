/**
 * @module src/compute/generators/cone-projection/gpu-runner
 * Shared WebGPU compute runner for `cone-projection` (`REQ-GEN-017` stage 2)
 * using `shaders/webgpu.wgsl` and `gpuFramework`'s shared device / GPU island.
 */

import {
  type ComputeProfile,
  EARTH_RADIUS_METERS,
  type GpuFrameworkService,
} from "../../../contracts/index.js";
import { PROJECTION_IDS } from "../../../geometry/projections.js";
import {
  ensureWebGpuBuffer,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";
import { type ConeProjectionInput, projectConeVertices } from "./generator.js";
import coneProjWgsl from "./shaders/webgpu.wgsl?raw";

const BUF = typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage : null;
const GPU_BUF_STORAGE = BUF ? BUF.STORAGE : 0x0080;
const GPU_BUF_COPY_DST = BUF ? BUF.COPY_DST : 0x0008;
const GPU_BUF_COPY_SRC = BUF ? BUF.COPY_SRC : 0x0004;
const GPU_BUF_MAP_READ = BUF ? BUF.MAP_READ : 0x0001;
const GPU_MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

export interface GpuConeProjectionRunner {
  run(
    profile: ComputeProfile,
    input: ConeProjectionInput,
    options?: { readback?: boolean },
  ): Promise<Float32Array>;
  dispose(): void;
}

function projKindToWgslId(kind: string): number | null {
  const idx = (PROJECTION_IDS as readonly string[]).indexOf(kind);
  return idx >= 0 ? idx : null;
}

/**
 * Creates a WebGPU compute runner for `cone-projection` covering all 7
 * canonical `PROJECTION_IDS`, with automatic CPU fallback for `webgl2` or
 * headless environments without WebGPU.
 */
export function createGpuConeProjectionRunner(
  gpuFramework?: GpuFrameworkService,
): GpuConeProjectionRunner {
  let cachedDevice: GPUDevice | null = null;
  let pipeline: GPUComputePipeline | null = null;
  let matBuf: GPUBuffer | null = null;
  let matCap = 0;
  let ecefBuf: GPUBuffer | null = null;
  let ecefCap = 0;
  let paramBuf: GPUBuffer | null = null;
  let outBuf: GPUBuffer | null = null;
  let outCap = 0;
  let readBuf: GPUBuffer | null = null;
  let readCap = 0;

  return {
    async run(
      profile: ComputeProfile,
      input: ConeProjectionInput,
      options?: { readback?: boolean },
    ): Promise<Float32Array> {
      const startKind = projKindToWgslId(input.projection.start);
      const endKind = projKindToWgslId(input.projection.end);
      if (
        profile !== "webgpu" ||
        startKind === null ||
        endKind === null ||
        input.cityCount <= 0
      ) {
        return projectConeVertices(input).coneVertices;
      }

      const device = await resolveSharedWebGpuDevice(gpuFramework);
      if (!device || typeof device.createShaderModule !== "function") {
        return projectConeVertices(input).coneVertices;
      }

      if (cachedDevice !== device || !pipeline) {
        cachedDevice = device;
        const mod = device.createShaderModule({ code: coneProjWgsl });
        pipeline = device.createComputePipeline({
          layout: "auto",
          compute: { module: mod, entryPoint: "main" },
        });
      }

      const mats32 =
        input.cityNedToEcef instanceof Float32Array
          ? input.cityNedToEcef
          : new Float32Array(input.cityNedToEcef);
      const matRes = ensureWebGpuBuffer(
        device,
        matBuf,
        matCap,
        Math.max(64, mats32.byteLength),
        GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
      );
      matBuf = matRes.buffer;
      matCap = matRes.capacity;
      device.queue.writeBuffer(matBuf, 0, mats32);

      const islandEcef =
        gpuFramework?.getGpuResource?.("coneFinalEcef")?.gpuBuffer;
      let activeEcefBuf: GPUBuffer;
      if (islandEcef) {
        activeEcefBuf = islandEcef;
      } else {
        const ecefRes = ensureWebGpuBuffer(
          device,
          ecefBuf,
          ecefCap,
          Math.max(16, input.coneFinalEcef.byteLength),
          GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
        );
        ecefBuf = ecefRes.buffer;
        ecefCap = ecefRes.capacity;
        device.queue.writeBuffer(
          ecefBuf,
          0,
          input.coneFinalEcef.buffer,
          input.coneFinalEcef.byteOffset,
          input.coneFinalEcef.byteLength,
        );
        activeEcefBuf = ecefBuf;
      }

      if (!paramBuf) {
        paramBuf = device.createBuffer({
          size: 32,
          usage: GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
        });
      }
      const pBuf = new ArrayBuffer(32);
      const u32 = new Uint32Array(pBuf);
      const f32 = new Float32Array(pBuf);
      u32[0] = input.cityCount;
      u32[1] = input.azimuthSampleCount;
      u32[2] = startKind;
      u32[3] = endKind;
      f32[4] = input.projection.percent;
      f32[5] = EARTH_RADIUS_METERS;
      device.queue.writeBuffer(paramBuf, 0, pBuf);

      const totalVerts = input.cityCount * (input.azimuthSampleCount + 1);
      const outBytes = Math.max(16, totalVerts * 3 * 4);
      const outRes = ensureWebGpuBuffer(
        device,
        outBuf,
        outCap,
        outBytes,
        GPU_BUF_STORAGE | GPU_BUF_COPY_SRC,
      );
      outBuf = outRes.buffer;
      outCap = outRes.capacity;

      const bg = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: matBuf } },
          { binding: 1, resource: { buffer: activeEcefBuf } },
          { binding: 2, resource: { buffer: paramBuf } },
          { binding: 3, resource: { buffer: outBuf } },
        ],
      });

      const sharedEnc = gpuFramework?.getActiveCommandEncoder?.() as
        | GPUCommandEncoder
        | null
        | undefined;
      const ownEnc = !sharedEnc;
      const enc = sharedEnc ?? device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(totalVerts / 64));
      pass.end();
      gpuFramework?.setGpuResource?.("coneVertices", {
        gpuBuffer: outBuf,
        byteLength: outBytes,
      });

      if (options?.readback === false) {
        if (ownEnc) device.queue.submit([enc.finish()]);
        return new Float32Array(0);
      }

      const readRes = ensureWebGpuBuffer(
        device,
        readBuf,
        readCap,
        outBytes,
        GPU_BUF_COPY_DST | GPU_BUF_MAP_READ,
      );
      readBuf = readRes.buffer;
      readCap = readRes.capacity;
      enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, outBytes);
      if (ownEnc) {
        device.queue.submit([enc.finish()]);
      } else if (gpuFramework?.endGpuIsland) {
        await gpuFramework.endGpuIsland();
      }
      await readBuf.mapAsync(GPU_MAP_READ);
      const out = new Float32Array(totalVerts * 3);
      out.set(
        new Float32Array(readBuf.getMappedRange()).subarray(0, out.length),
      );
      readBuf.unmap();
      return out;
    },
    dispose(): void {
      matBuf?.destroy();
      ecefBuf?.destroy();
      paramBuf?.destroy();
      outBuf?.destroy();
      readBuf?.destroy();
      matBuf = null;
      ecefBuf = null;
      paramBuf = null;
      outBuf = null;
      readBuf = null;
      pipeline = null;
      cachedDevice = null;
    },
  };
}
