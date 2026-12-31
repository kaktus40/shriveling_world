/**
 * @module src/compute/generators/time-space-anamorphosis/gpu-runner
 * GPU-first executor for `time-space-anamorphosis` (`REQ-GEN-028`), running
 * the 40 spherical damped MDS relaxation iterations in `shaders/webgpu.wgsl`
 * with ping-pong `GPUBuffer`s on WebGPU and CPU fallback.
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import { resolveSharedWebGpuDevice } from "../../gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

const BUF =
  typeof GPUBufferUsage !== "undefined"
    ? GPUBufferUsage
    : { STORAGE: 0x80, COPY_DST: 0x08, COPY_SRC: 0x04, MAP_READ: 0x01 };
const MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

import {
  blendDirectionsAndRebuildMatrices,
  buildUnitDirsFromMatrices,
  evaluateDirectionalAlpha,
  type LinkSample,
  MIN_COS_ALPHA,
  normalizeAzimuth,
} from "./anamorphosis-common.js";
import {
  computeTimeSpaceAnamorphosis,
  type TimeSpaceAnamorphosisInput,
  type TimeSpaceAnamorphosisResult,
} from "./generator.js";
import mdsWebgpuWgsl from "./shaders/webgpu.wgsl?raw";

export interface GpuAnamorphosisRunner {
  run(
    profile: ComputeProfile,
    input: TimeSpaceAnamorphosisInput,
  ): Promise<TimeSpaceAnamorphosisResult>;
  dispose(): void;
}

/** Creates a reusable WebGPU runner for `time-space-anamorphosis`. */
export function createGpuAnamorphosisRunner(
  gpuFramework?: GpuFrameworkService,
): GpuAnamorphosisRunner {
  let gpuDevice: GPUDevice | null = null;
  let gpuPipeline: GPUComputePipeline | null = null;

  async function ensureWebGpu(): Promise<{
    device: GPUDevice;
    pipeline: GPUComputePipeline;
  } | null> {
    if (!gpuDevice) {
      gpuDevice = await resolveSharedWebGpuDevice(gpuFramework);
      if (!gpuDevice) return null;
    }
    if (!gpuPipeline) {
      const module = gpuDevice.createShaderModule({ code: mdsWebgpuWgsl });
      gpuPipeline = gpuDevice.createComputePipeline({
        layout: "auto",
        compute: { module, entryPoint: "main" },
      });
    }
    return { device: gpuDevice, pipeline: gpuPipeline };
  }

  return {
    async run(profile, input) {
      const C = input.cityCount;
      const lambda = Math.max(0, Math.min(1, input.anamorphosisPercent / 100));
      if (profile !== "webgpu" || lambda <= 0 || C < 2) {
        return computeTimeSpaceAnamorphosis(input);
      }
      const gpu = await ensureWebGpu();
      if (!gpu) {
        return computeTimeSpaceAnamorphosis(input);
      }

      const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
      const pinnedMask = new Uint8Array(C);
      const origMatrices = new Float64Array(C * 16);
      for (let i = 0; i < C * 16; i += 1) {
        origMatrices[i] = input.cityNedToEcef[i] ?? 0;
      }

      const rowOff = input.yearIndex * input.modeCount;
      const vMax = Math.max(1e-6, input.vMaxMps);
      const linksByCity: { nb: number; m: number }[][] = Array.from(
        { length: C },
        () => [],
      );
      for (let e = 0; e < input.edgeOriginIndexes.length; e += 1) {
        if (
          input.year < input.edgeYearBegins[e] ||
          input.year > input.edgeYearEnds[e]
        ) {
          continue;
        }
        const o = input.edgeOriginIndexes[e];
        const d = input.edgeDestIndexes[e];
        const m = input.edgeModeDenseIndexes[e];
        if (o < 0 || o >= C || d < 0 || d >= C || o === d) continue;
        const alpha = input.modeAlpha[rowOff + m] ?? -1;
        const speed = input.modeSpeedMps[rowOff + m] ?? -1;
        if (alpha < 0 || speed <= 0) continue;
        if (speed >= vMax * 0.999) {
          pinnedMask[o] = 1;
          pinnedMask[d] = 1;
        }
        if (input.modeTerrestrialFlags[m] === 1) {
          linksByCity[o].push({ nb: d, m });
          linksByCity[d].push({ nb: o, m });
        }
      }

      let fallbackRoadSpeed = input.roadSpeedMps ?? 0;
      if (fallbackRoadSpeed <= 0) {
        let minPosSpeed = vMax;
        for (let m = 0; m < input.modeCount; m += 1) {
          const sp = input.modeSpeedMps[rowOff + m] ?? -1;
          if (sp > 0 && sp < minPosSpeed) minPosSpeed = sp;
        }
        fallbackRoadSpeed = minPosSpeed;
      }
      if (
        input.knnSelectedBySector &&
        input.neighborLimit &&
        input.neighborLimit > 0
      ) {
        const kLimit = Math.min(
          input.neighborLimit,
          input.kSelectedNeighbor ?? input.neighborLimit,
        );
        for (let i = 0; i < C; i += 1) {
          if (pinnedMask[i] === 1 || linksByCity[i].length > 0) continue;
          const base = i * input.neighborLimit;
          for (let k = 0; k < kLimit; k += 1) {
            const nb = input.knnSelectedBySector[base + k];
            if (nb >= 0 && nb < C && nb !== i) {
              linksByCity[i].push({ nb, m: -1 });
            }
          }
        }
      }

      const origDirs = buildUnitDirsFromMatrices(C, origMatrices);
      const dirsA = new Float32Array(C * 4);
      for (let c = 0; c < C; c += 1) {
        dirsA[c * 4 + 0] = origDirs[c * 3 + 0];
        dirsA[c * 4 + 1] = origDirs[c * 3 + 1];
        dirsA[c * 4 + 2] = origDirs[c * 3 + 2];
        dirsA[c * 4 + 3] = 1;
      }

      const linkRanges = new Uint32Array(C * 2);
      const flatEdges: { nb: number; targetTheta: number }[] = [];
      for (let i = 0; i < C; i += 1) {
        const start = flatEdges.length;
        for (const { nb: j, m } of linksByCity[i]) {
          const oDot = Math.max(
            -1,
            Math.min(
              1,
              origDirs[i * 3 + 0] * origDirs[j * 3 + 0] +
                origDirs[i * 3 + 1] * origDirs[j * 3 + 1] +
                origDirs[i * 3 + 2] * origDirs[j * 3 + 2],
            ),
          );
          const origTheta = Math.acos(oDot);
          if (origTheta < 1e-6) continue;
          const speed =
            m >= 0
              ? (input.modeSpeedMps[rowOff + m] ?? vMax)
              : fallbackRoadSpeed;
          const ratio = Math.max(1, vMax / Math.max(1e-3, speed));
          flatEdges.push({
            nb: j,
            targetTheta: Math.min(Math.PI * 0.85, origTheta * ratio),
          });
        }
        linkRanges[i * 2 + 0] = start;
        linkRanges[i * 2 + 1] = flatEdges.length - start;
      }

      if (flatEdges.length === 0) {
        return computeTimeSpaceAnamorphosis(input);
      }

      const edgeBytes = new ArrayBuffer(flatEdges.length * 8);
      const edgeU32 = new Uint32Array(edgeBytes);
      const edgeF32 = new Float32Array(edgeBytes);
      for (let e = 0; e < flatEdges.length; e += 1) {
        edgeU32[e * 2 + 0] = flatEdges[e].nb;
        edgeF32[e * 2 + 1] = flatEdges[e].targetTheta;
      }
      const pinnedU32 = new Uint32Array(C);
      for (let c = 0; c < C; c += 1) pinnedU32[c] = pinnedMask[c];

      const { device, pipeline } = gpu;
      const bufA = device.createBuffer({
        size: dirsA.byteLength,
        usage: BUF.STORAGE | BUF.COPY_DST | BUF.COPY_SRC,
      });
      const bufB = device.createBuffer({
        size: dirsA.byteLength,
        usage: BUF.STORAGE | BUF.COPY_SRC,
      });
      const bufRanges = device.createBuffer({
        size: linkRanges.byteLength,
        usage: BUF.STORAGE | BUF.COPY_DST,
      });
      const bufEdges = device.createBuffer({
        size: edgeBytes.byteLength,
        usage: BUF.STORAGE | BUF.COPY_DST,
      });
      const bufPinned = device.createBuffer({
        size: pinnedU32.byteLength,
        usage: BUF.STORAGE | BUF.COPY_DST,
      });
      const bufRead = device.createBuffer({
        size: dirsA.byteLength,
        usage: BUF.MAP_READ | BUF.COPY_DST,
      });

      device.queue.writeBuffer(bufA, 0, dirsA);
      device.queue.writeBuffer(bufRanges, 0, linkRanges);
      device.queue.writeBuffer(bufEdges, 0, edgeBytes);
      device.queue.writeBuffer(bufPinned, 0, pinnedU32);

      const bgAB = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: bufA } },
          { binding: 1, resource: { buffer: bufRanges } },
          { binding: 2, resource: { buffer: bufEdges } },
          { binding: 3, resource: { buffer: bufPinned } },
          { binding: 4, resource: { buffer: bufB } },
        ],
      });
      const bgBA = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: bufB } },
          { binding: 1, resource: { buffer: bufRanges } },
          { binding: 2, resource: { buffer: bufEdges } },
          { binding: 3, resource: { buffer: bufPinned } },
          { binding: 4, resource: { buffer: bufA } },
        ],
      });

      const enc = device.createCommandEncoder();
      const groups = Math.ceil(C / 64);
      for (let it = 0; it < 40; it += 1) {
        const pass = enc.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, it % 2 === 0 ? bgAB : bgBA);
        pass.dispatchWorkgroups(groups);
        pass.end();
      }
      enc.copyBufferToBuffer(bufA, 0, bufRead, 0, dirsA.byteLength);
      device.queue.submit([enc.finish()]);

      await bufRead.mapAsync(MAP_READ);
      const finalDirs4 = new Float32Array(bufRead.getMappedRange()).slice();
      bufRead.unmap();
      bufA.destroy();
      bufB.destroy();
      bufRanges.destroy();
      bufEdges.destroy();
      bufPinned.destroy();
      bufRead.destroy();

      const curDirs = new Float64Array(C * 3);
      for (let c = 0; c < C; c += 1) {
        curDirs[c * 3 + 0] = finalDirs4[c * 4 + 0];
        curDirs[c * 3 + 1] = finalDirs4[c * 4 + 1];
        curDirs[c * 3 + 2] = finalDirs4[c * 4 + 2];
      }

      const {
        deformedCityNedToEcef,
        blendedLonLat,
        cityDisplacementMeters,
        movedCityCount,
        maxDisplacementMeters,
      } = blendDirectionsAndRebuildMatrices(
        C,
        origDirs,
        curDirs,
        origMatrices,
        pinnedMask,
        lambda,
        R,
      );

      const linkSamples: LinkSample[][] = Array.from({ length: C }, () => []);
      for (let i = 0; i < C; i += 1) {
        const matBase = i * 16;
        const nx = deformedCityNedToEcef[matBase + 0];
        const ny = deformedCityNedToEcef[matBase + 1];
        const nz = deformedCityNedToEcef[matBase + 2];
        const ex = deformedCityNedToEcef[matBase + 4];
        const ey = deformedCityNedToEcef[matBase + 5];
        const ez = deformedCityNedToEcef[matBase + 6];
        const ux =
          Math.cos(blendedLonLat[i * 2 + 1]) *
          Math.cos(blendedLonLat[i * 2 + 0]);
        const uy =
          Math.cos(blendedLonLat[i * 2 + 1]) *
          Math.sin(blendedLonLat[i * 2 + 0]);
        const uz = Math.sin(blendedLonLat[i * 2 + 1]);

        for (const { nb: j, m } of linksByCity[i]) {
          const oDot = Math.max(
            -1,
            Math.min(
              1,
              origDirs[i * 3 + 0] * origDirs[j * 3 + 0] +
                origDirs[i * 3 + 1] * origDirs[j * 3 + 1] +
                origDirs[i * 3 + 2] * origDirs[j * 3 + 2],
            ),
          );
          const origDistMeters = Math.acos(oDot) * R;
          if (origDistMeters < 1) continue;
          const jx =
            Math.cos(blendedLonLat[j * 2 + 1]) *
            Math.cos(blendedLonLat[j * 2 + 0]);
          const jy =
            Math.cos(blendedLonLat[j * 2 + 1]) *
            Math.sin(blendedLonLat[j * 2 + 0]);
          const jz = Math.sin(blendedLonLat[j * 2 + 1]);
          const nDot = Math.max(-1, Math.min(1, ux * jx + uy * jy + uz * jz));
          const newDistMeters = Math.acos(nDot) * R;
          const origAlpha =
            m >= 0
              ? (input.modeAlpha[rowOff + m] ?? input.roadAlpha)
              : input.roadAlpha;
          const clampedOrigAlpha = origAlpha >= 0 ? origAlpha : input.roadAlpha;
          const cosNew = Math.max(
            MIN_COS_ALPHA,
            Math.min(
              1,
              (newDistMeters / origDistMeters) * Math.cos(clampedOrigAlpha),
            ),
          );
          const tx = jx - nDot * ux;
          const ty = jy - nDot * uy;
          const tz = jz - nDot * uz;
          linkSamples[i].push({
            neighbor: j,
            azRad: normalizeAzimuth(
              Math.atan2(
                ex * tx + ey * ty + ez * tz,
                nx * tx + ny * ty + nz * tz,
              ),
            ),
            origDistMeters,
            newDistMeters,
            origAlphaRad: clampedOrigAlpha,
            newAlphaRad: Math.acos(cosNew),
          });
        }
        linkSamples[i].sort((a, b) => a.azRad - b.azRad);
      }

      return {
        deformedCityNedToEcef,
        pinnedMask,
        cityDisplacementMeters,
        movedCityCount,
        maxDisplacementMeters,
        cityEffectiveAlphaByAzimuth: (cityIndex, azimuthRad) =>
          evaluateDirectionalAlpha(
            linkSamples,
            cityIndex,
            azimuthRad,
            input.roadAlpha,
          ),
      };
    },
    dispose() {
      gpuDevice = null;
      gpuPipeline = null;
    },
  };
}
