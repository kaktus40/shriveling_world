/**
 * @module src/compute/generators/cone-geometry/gpu-runner
 * GPU-first executor for `cone-geometry` (`REQ-GEN-017` stage 1), running
 * `shaders/webgpu.wgsl` on WebGPU or `shaders/webgl2.frag` on WebGL2 via the
 * shared `gpuFramework` context, with GPU-island buffer hand-off (`coneFinalEcef`)
 * and automatic CPU fallback (`computeConeGeometry`).
 */

import type {
  ComputeProfile,
  ConeRestrictionMode,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  compileWebGl2Program,
  ensureWebGpuBuffer,
  FULLSCREEN_QUAD_VERT_300_ES,
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

import {
  type ConeGeometryInput,
  type ConeGeometryResult,
  computeConeGeometry,
} from "./generator.js";
import geomWebgl2Frag from "./shaders/webgl2.frag?raw";
import geomWebgpuWgsl from "./shaders/webgpu.wgsl?raw";

const BUF =
  typeof GPUBufferUsage !== "undefined"
    ? GPUBufferUsage
    : { UNIFORM: 64, STORAGE: 128, COPY_DST: 8, COPY_SRC: 4, MAP_READ: 1 };
const MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

export interface GpuConeGeometryRunOptions {
  readonly readback?: boolean;
}

export interface GpuConeGeometryRunner {
  run(
    profile: ComputeProfile,
    input: ConeGeometryInput,
    options?: GpuConeGeometryRunOptions,
  ): Promise<ConeGeometryResult>;
  dispose(): void;
}

function restrictionModeCode(mode: ConeRestrictionMode): number {
  if (mode === "raw") return 0;
  if (mode === "cones-only") return 1;
  if (mode === "countries-only") return 2;
  return 3;
}

function packCityPos(
  cityCount: number,
  cityNedToEcef: Float64Array | Float32Array,
  dst?: Float32Array,
): Float32Array {
  const out =
    dst && dst.length === cityCount * 4 ? dst : new Float32Array(cityCount * 4);
  for (let c = 0; c < cityCount; c += 1) {
    out[c * 4 + 0] = cityNedToEcef[c * 16 + 12];
    out[c * 4 + 1] = cityNedToEcef[c * 16 + 13];
    out[c * 4 + 2] = cityNedToEcef[c * 16 + 14];
    out[c * 4 + 3] = 1;
  }
  return out;
}

function packRawRimAlpha(
  totalRays: number,
  rawConeRimEcef: Float32Array,
  coneAlphaByRay: Float32Array,
  dst?: Float32Array,
): Float32Array {
  const out =
    dst && dst.length === totalRays * 4 ? dst : new Float32Array(totalRays * 4);
  for (let i = 0; i < totalRays; i += 1) {
    out[i * 4 + 0] = rawConeRimEcef[i * 4 + 0];
    out[i * 4 + 1] = rawConeRimEcef[i * 4 + 1];
    out[i * 4 + 2] = rawConeRimEcef[i * 4 + 2];
    out[i * 4 + 3] = coneAlphaByRay[i];
  }
  return out;
}

function packSanitizedInf(
  len: number,
  src?: Float32Array,
  dst?: Float32Array,
): Float32Array {
  const out = dst && dst.length === len ? dst : new Float32Array(len);
  if (!src) {
    out.fill(1e30);
    return out;
  }
  for (let i = 0; i < len; i += 1) {
    const v = src[i];
    out[i] = Number.isFinite(v) ? v : 1e30;
  }
  return out;
}

/** Creates a reusable GPU runner for `cone-geometry`. */
export function createGpuConeGeometryRunner(
  gpuFramework?: GpuFrameworkService,
): GpuConeGeometryRunner {
  let gpuDevice: GPUDevice | null = null;
  let gpuPipeline: GPUComputePipeline | null = null;
  let gpuPool: {
    paramsBuf: GPUBuffer | null;
    cityBuf: GPUBuffer | null;
    cityCap: number;
    rimBuf: GPUBuffer | null;
    rimCap: number;
    tConesBuf: GPUBuffer | null;
    tConesCap: number;
    tPaysBuf: GPUBuffer | null;
    tPaysCap: number;
    outEcefBuf: GPUBuffer | null;
    outEcefCap: number;
    outUvBuf: GPUBuffer | null;
    outUvCap: number;
    readEcefBuf: GPUBuffer | null;
    readEcefCap: number;
    readUvBuf: GPUBuffer | null;
    readUvCap: number;
  } = {
    paramsBuf: null,
    cityBuf: null,
    cityCap: 0,
    rimBuf: null,
    rimCap: 0,
    tConesBuf: null,
    tConesCap: 0,
    tPaysBuf: null,
    tPaysCap: 0,
    outEcefBuf: null,
    outEcefCap: 0,
    outUvBuf: null,
    outUvCap: 0,
    readEcefBuf: null,
    readEcefCap: 0,
    readUvBuf: null,
    readUvCap: 0,
  };

  let gl: WebGL2RenderingContext | null = null;
  let glProg: WebGLProgram | null = null;
  let glFbo: WebGLFramebuffer | null = null;
  let scratchCity: Float32Array | undefined;
  let scratchRim: Float32Array | undefined;
  let scratchCones: Float32Array | undefined;
  let scratchPays: Float32Array | undefined;

  async function ensureWebGpu(): Promise<{
    device: GPUDevice;
    pipeline: GPUComputePipeline;
  } | null> {
    if (!gpuDevice) {
      gpuDevice = await resolveSharedWebGpuDevice(gpuFramework);
      if (!gpuDevice) return null;
    }
    if (!gpuPipeline) {
      const module = gpuDevice.createShaderModule({ code: geomWebgpuWgsl });
      gpuPipeline = gpuDevice.createComputePipeline({
        layout: "auto",
        compute: { module, entryPoint: "main" },
      });
    }
    return { device: gpuDevice, pipeline: gpuPipeline };
  }

  function ensureWebGl2() {
    if (!gl) {
      const ctx = resolveSharedWebGl2Context(gpuFramework);
      if (!ctx) return null;
      gl = ctx;
      try {
        glProg = compileWebGl2Program(
          gl,
          FULLSCREEN_QUAD_VERT_300_ES,
          geomWebgl2Frag,
        );
      } catch {
        return null;
      }
      glFbo = gl.createFramebuffer();
    }
    return gl && glProg && glFbo ? { gl, prog: glProg, fbo: glFbo } : null;
  }

  async function runWebGpu(
    input: ConeGeometryInput,
    readback = true,
  ): Promise<ConeGeometryResult | null> {
    const ctx = await ensureWebGpu();
    if (!ctx) return null;
    const { device, pipeline } = ctx;
    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const totalRays = C * N;
    const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;

    scratchCity = packCityPos(C, input.cityNedToEcef, scratchCity);
    scratchRim = packRawRimAlpha(
      totalRays,
      input.rawConeRimEcef,
      input.coneAlphaByRay,
      scratchRim,
    );
    const sharedTCones =
      gpuFramework?.getGpuResource?.("tConesMeters")?.gpuBuffer ?? null;
    if (!sharedTCones) {
      scratchCones = packSanitizedInf(
        totalRays,
        input.tConesMeters,
        scratchCones,
      );
    }
    scratchPays = packSanitizedInf(C * 72, input.tPaysRadians, scratchPays);

    if (!gpuPool.paramsBuf) {
      gpuPool.paramsBuf = device.createBuffer({
        size: 16,
        usage: BUF.UNIFORM | BUF.COPY_DST,
      });
    }
    const rCity = ensureWebGpuBuffer(
      device,
      gpuPool.cityBuf,
      gpuPool.cityCap,
      scratchCity.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rRim = ensureWebGpuBuffer(
      device,
      gpuPool.rimBuf,
      gpuPool.rimCap,
      scratchRim.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rCones = ensureWebGpuBuffer(
      device,
      gpuPool.tConesBuf,
      gpuPool.tConesCap,
      totalRays * 4,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rPays = ensureWebGpuBuffer(
      device,
      gpuPool.tPaysBuf,
      gpuPool.tPaysCap,
      scratchPays.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rOutEcef = ensureWebGpuBuffer(
      device,
      gpuPool.outEcefBuf,
      gpuPool.outEcefCap,
      totalRays * 16,
      BUF.STORAGE | BUF.COPY_SRC,
    );
    const rOutUv = ensureWebGpuBuffer(
      device,
      gpuPool.outUvBuf,
      gpuPool.outUvCap,
      totalRays * 8,
      BUF.STORAGE | BUF.COPY_SRC,
    );
    const rReadEcef = ensureWebGpuBuffer(
      device,
      gpuPool.readEcefBuf,
      gpuPool.readEcefCap,
      totalRays * 16,
      BUF.MAP_READ | BUF.COPY_DST,
    );
    const rReadUv = ensureWebGpuBuffer(
      device,
      gpuPool.readUvBuf,
      gpuPool.readUvCap,
      totalRays * 8,
      BUF.MAP_READ | BUF.COPY_DST,
    );

    gpuPool.cityBuf = rCity.buffer;
    gpuPool.cityCap = rCity.capacity;
    gpuPool.rimBuf = rRim.buffer;
    gpuPool.rimCap = rRim.capacity;
    gpuPool.tConesBuf = rCones.buffer;
    gpuPool.tConesCap = rCones.capacity;
    gpuPool.tPaysBuf = rPays.buffer;
    gpuPool.tPaysCap = rPays.capacity;
    gpuPool.outEcefBuf = rOutEcef.buffer;
    gpuPool.outEcefCap = rOutEcef.capacity;
    gpuPool.outUvBuf = rOutUv.buffer;
    gpuPool.outUvCap = rOutUv.capacity;
    gpuPool.readEcefBuf = rReadEcef.buffer;
    gpuPool.readEcefCap = rReadEcef.capacity;
    gpuPool.readUvBuf = rReadUv.buffer;
    gpuPool.readUvCap = rReadUv.capacity;

    const pBuf = new ArrayBuffer(16);
    const pU32 = new Uint32Array(pBuf);
    const pF32 = new Float32Array(pBuf);
    pU32[0] = C;
    pU32[1] = N;
    pU32[2] = restrictionModeCode(input.coneRestrictionMode);
    pF32[3] = R;

    device.queue.writeBuffer(gpuPool.paramsBuf, 0, pBuf);
    device.queue.writeBuffer(
      rCity.buffer,
      0,
      scratchCity.buffer,
      scratchCity.byteOffset,
      scratchCity.byteLength,
    );
    device.queue.writeBuffer(
      rRim.buffer,
      0,
      scratchRim.buffer,
      scratchRim.byteOffset,
      scratchRim.byteLength,
    );
    if (!sharedTCones && scratchCones) {
      device.queue.writeBuffer(
        rCones.buffer,
        0,
        scratchCones.buffer,
        scratchCones.byteOffset,
        scratchCones.byteLength,
      );
    }
    device.queue.writeBuffer(
      rPays.buffer,
      0,
      scratchPays.buffer,
      scratchPays.byteOffset,
      scratchPays.byteLength,
    );

    const tConesBindingBuf = sharedTCones ?? rCones.buffer;
    const bg = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: gpuPool.paramsBuf } },
        { binding: 1, resource: { buffer: rCity.buffer } },
        { binding: 2, resource: { buffer: rRim.buffer } },
        { binding: 3, resource: { buffer: tConesBindingBuf } },
        { binding: 4, resource: { buffer: rPays.buffer } },
        { binding: 5, resource: { buffer: rOutEcef.buffer } },
        { binding: 6, resource: { buffer: rOutUv.buffer } },
      ],
    });

    const sharedEnc = gpuFramework?.getActiveCommandEncoder?.() ?? null;
    const enc = sharedEnc ?? device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(totalRays / 64));
    pass.end();

    gpuFramework?.setGpuResource?.("coneFinalEcef", {
      gpuBuffer: rOutEcef.buffer,
      byteLength: totalRays * 16,
    });
    if (!readback && sharedEnc) {
      return {
        cityCount: C,
        azimuthSampleCount: N,
        coneFinalEcef: new Float32Array(0),
        coneUvs: new Float32Array(0),
      };
    }

    if (readback) {
      enc.copyBufferToBuffer(
        rOutEcef.buffer,
        0,
        rReadEcef.buffer,
        0,
        totalRays * 16,
      );
      enc.copyBufferToBuffer(
        rOutUv.buffer,
        0,
        rReadUv.buffer,
        0,
        totalRays * 8,
      );
    }
    if (sharedEnc) {
      await gpuFramework?.endGpuIsland?.();
    } else {
      device.queue.submit([enc.finish()]);
    }
    if (!readback) {
      return {
        cityCount: C,
        azimuthSampleCount: N,
        coneFinalEcef: new Float32Array(0),
        coneUvs: new Float32Array(0),
      };
    }

    await Promise.all([
      rReadEcef.buffer.mapAsync(MAP_READ),
      rReadUv.buffer.mapAsync(MAP_READ),
    ]);
    const coneFinalEcef = new Float32Array(
      rReadEcef.buffer.getMappedRange(0, totalRays * 16),
    ).slice();
    const coneUvs = new Float32Array(
      rReadUv.buffer.getMappedRange(0, totalRays * 8),
    ).slice();
    rReadEcef.buffer.unmap();
    rReadUv.buffer.unmap();

    return { cityCount: C, azimuthSampleCount: N, coneFinalEcef, coneUvs };
  }

  function runWebGl2(input: ConeGeometryInput): ConeGeometryResult | null {
    const ctx = ensureWebGl2();
    if (!ctx) return null;
    const { gl: g, prog, fbo } = ctx;
    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const totalRays = C * N;
    const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;

    scratchCity = packCityPos(C, input.cityNedToEcef, scratchCity);
    scratchRim = packRawRimAlpha(
      totalRays,
      input.rawConeRimEcef,
      input.coneAlphaByRay,
      scratchRim,
    );
    scratchCones = packSanitizedInf(
      totalRays,
      input.tConesMeters,
      scratchCones,
    );
    scratchPays = packSanitizedInf(C * 72, input.tPaysRadians, scratchPays);

    const mkTex = (
      w: number,
      h: number,
      internalFmt: number,
      fmt: number,
      data: Float32Array | null,
    ): WebGLTexture => {
      const tex = g.createTexture();
      if (!tex) throw new Error("Failed to create texture");
      g.bindTexture(g.TEXTURE_2D, tex);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texImage2D(g.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, g.FLOAT, data);
      return tex;
    };

    const tCity = mkTex(1, C, g.RGBA32F, g.RGBA, scratchCity);
    const tRim = mkTex(N, C, g.RGBA32F, g.RGBA, scratchRim);
    const tCones = mkTex(N, C, g.R32F, g.RED, scratchCones);
    const tPays = mkTex(72, C, g.R32F, g.RED, scratchPays);
    const tOutEcef = mkTex(N, C, g.RGBA32F, g.RGBA, null);
    const tOutUv = mkTex(N, C, g.RGBA32F, g.RGBA, null);

    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.framebufferTexture2D(
      g.FRAMEBUFFER,
      g.COLOR_ATTACHMENT0,
      g.TEXTURE_2D,
      tOutEcef,
      0,
    );
    g.framebufferTexture2D(
      g.FRAMEBUFFER,
      g.COLOR_ATTACHMENT1,
      g.TEXTURE_2D,
      tOutUv,
      0,
    );
    g.drawBuffers([g.COLOR_ATTACHMENT0, g.COLOR_ATTACHMENT1]);
    g.viewport(0, 0, N, C);
    g.useProgram(prog);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, tCity);
    g.uniform1i(g.getUniformLocation(prog, "u_cityPos"), 0);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, tRim);
    g.uniform1i(g.getUniformLocation(prog, "u_rawRimAlpha"), 1);
    g.activeTexture(g.TEXTURE2);
    g.bindTexture(g.TEXTURE_2D, tCones);
    g.uniform1i(g.getUniformLocation(prog, "u_tCones"), 2);
    g.activeTexture(g.TEXTURE3);
    g.bindTexture(g.TEXTURE_2D, tPays);
    g.uniform1i(g.getUniformLocation(prog, "u_tPays"), 3);
    g.uniform1i(g.getUniformLocation(prog, "u_cityCount"), C);
    g.uniform1i(g.getUniformLocation(prog, "u_azimuthCount"), N);
    g.uniform1i(
      g.getUniformLocation(prog, "u_restrictionMode"),
      restrictionModeCode(input.coneRestrictionMode),
    );
    g.uniform1f(g.getUniformLocation(prog, "u_earthRadius"), R);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    const coneFinalEcef = new Float32Array(totalRays * 4);
    g.readBuffer(g.COLOR_ATTACHMENT0);
    g.readPixels(0, 0, N, C, g.RGBA, g.FLOAT, coneFinalEcef);

    const uvRgba = new Float32Array(totalRays * 4);
    g.readBuffer(g.COLOR_ATTACHMENT1);
    g.readPixels(0, 0, N, C, g.RGBA, g.FLOAT, uvRgba);
    const coneUvs = new Float32Array(totalRays * 2);
    for (let i = 0; i < totalRays; i += 1) {
      coneUvs[i * 2 + 0] = uvRgba[i * 4 + 0];
      coneUvs[i * 2 + 1] = uvRgba[i * 4 + 1];
    }

    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.deleteTexture(tCity);
    g.deleteTexture(tRim);
    g.deleteTexture(tCones);
    g.deleteTexture(tPays);
    g.deleteTexture(tOutEcef);
    g.deleteTexture(tOutUv);

    return { cityCount: C, azimuthSampleCount: N, coneFinalEcef, coneUvs };
  }

  return {
    async run(profile, input, options) {
      if (input.cityCount <= 0 || input.azimuthSampleCount <= 0) {
        return {
          cityCount: input.cityCount,
          azimuthSampleCount: input.azimuthSampleCount,
          coneFinalEcef: new Float32Array(0),
          coneUvs: new Float32Array(0),
        };
      }
      if (profile === "webgpu") {
        const res = await runWebGpu(input, options?.readback ?? true);
        if (res) return res;
      } else if (profile === "webgl2") {
        const res = runWebGl2(input);
        if (res) return res;
      }
      return computeConeGeometry(input);
    },
    dispose() {
      gpuPool.paramsBuf?.destroy();
      gpuPool.cityBuf?.destroy();
      gpuPool.rimBuf?.destroy();
      gpuPool.tConesBuf?.destroy();
      gpuPool.tPaysBuf?.destroy();
      gpuPool.outEcefBuf?.destroy();
      gpuPool.outUvBuf?.destroy();
      gpuPool.readEcefBuf?.destroy();
      gpuPool.readUvBuf?.destroy();
      gpuPool = {
        paramsBuf: null,
        cityBuf: null,
        cityCap: 0,
        rimBuf: null,
        rimCap: 0,
        tConesBuf: null,
        tConesCap: 0,
        tPaysBuf: null,
        tPaysCap: 0,
        outEcefBuf: null,
        outEcefCap: 0,
        outUvBuf: null,
        outUvCap: 0,
        readEcefBuf: null,
        readEcefCap: 0,
        readUvBuf: null,
        readUvCap: 0,
      };
      gpuDevice = null;
      gpuPipeline = null;
      if (gl) {
        if (glProg) gl.deleteProgram(glProg);
        if (glFbo) gl.deleteFramebuffer(glFbo);
      }
      gl = null;
      glProg = null;
      glFbo = null;
    },
  };
}
