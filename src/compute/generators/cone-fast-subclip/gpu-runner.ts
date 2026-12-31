/**
 * @module src/compute/generators/cone-fast-subclip/gpu-runner
 * GPU-first executor for `cone-fast-subclip` (`REQ-GEN-032`), running
 * `shaders/webgpu.wgsl` on WebGPU or `shaders/webgl2.frag` on WebGL2,
 * with automatic CPU fallback (`computeConeFastSubclip`).
 */

import type {
  ComputeProfile,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  compileWebGl2Program,
  FULLSCREEN_QUAD_VERT_300_ES,
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";
import { packRimAlpha } from "../cone-flat-junction/gpu-backends.js";
import {
  type ConeFastSubclipInput,
  computeConeFastSubclip,
} from "./generator.js";
import subclipWebgl2Frag from "./shaders/webgl2.frag?raw";
import subclipWebgpuWgsl from "./shaders/webgpu.wgsl?raw";

const BUF =
  typeof GPUBufferUsage !== "undefined"
    ? GPUBufferUsage
    : { STORAGE: 0x80, COPY_DST: 0x08, COPY_SRC: 0x04, MAP_READ: 0x01 };
const MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

export interface GpuFastSubclipRunOptions {
  readonly readback?: boolean;
}

export interface GpuFastSubclipRunner {
  run(
    profile: ComputeProfile,
    input: ConeFastSubclipInput,
    options?: GpuFastSubclipRunOptions,
  ): Promise<Float32Array>;
  dispose(): void;
}

/** Creates a reusable GPU runner for `cone-fast-subclip`. */
export function createGpuFastSubclipRunner(
  gpuFramework?: GpuFrameworkService,
): GpuFastSubclipRunner {
  let gpuDevice: GPUDevice | null = null;
  let gpuPipeline: GPUComputePipeline | null = null;
  let gpuPool: {
    matBuf: GPUBuffer | null;
    matCap: number;
    rimBuf: GPUBuffer | null;
    rimCap: number;
    knnBuf: GPUBuffer | null;
    knnCap: number;
    outBuf: GPUBuffer | null;
    outCap: number;
    readBuf: GPUBuffer | null;
    readCap: number;
    bg: GPUBindGroup | null;
  } = {
    matBuf: null,
    matCap: 0,
    rimBuf: null,
    rimCap: 0,
    knnBuf: null,
    knnCap: 0,
    outBuf: null,
    outCap: 0,
    readBuf: null,
    readCap: 0,
    bg: null,
  };
  let gl: WebGL2RenderingContext | null = null;
  let glProg: WebGLProgram | null = null;
  let glFbo: WebGLFramebuffer | null = null;

  async function ensureWebGpu(): Promise<{
    device: GPUDevice;
    pipeline: GPUComputePipeline;
  } | null> {
    if (!gpuDevice) {
      gpuDevice = await resolveSharedWebGpuDevice(gpuFramework);
      if (!gpuDevice) return null;
    }
    if (!gpuPipeline) {
      const module = gpuDevice.createShaderModule({ code: subclipWebgpuWgsl });
      gpuPipeline = gpuDevice.createComputePipeline({
        layout: "auto",
        compute: { module, entryPoint: "main" },
      });
    }
    return { device: gpuDevice, pipeline: gpuPipeline };
  }

  function ensureWebGl2(): {
    gl: WebGL2RenderingContext;
    prog: WebGLProgram;
    fbo: WebGLFramebuffer;
  } | null {
    if (!gl) {
      const ctx = resolveSharedWebGl2Context(gpuFramework);
      if (!ctx) return null;
      gl = ctx;
      try {
        glProg = compileWebGl2Program(
          gl,
          FULLSCREEN_QUAD_VERT_300_ES,
          subclipWebgl2Frag,
        );
      } catch {
        return null;
      }
      glFbo = gl.createFramebuffer();
    }
    return gl && glProg && glFbo ? { gl, prog: glProg, fbo: glFbo } : null;
  }

  async function runWebGpu(
    input: ConeFastSubclipInput,
    rimAlpha: Float32Array,
    readback = true,
  ): Promise<Float32Array | null> {
    const ctx = await ensureWebGpu();
    if (!ctx) return null;
    const { device, pipeline } = ctx;
    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const totalRays = C * N;

    const matF32 = new Float32Array(C * 16);
    for (let i = 0; i < C * 16; i += 1) matF32[i] = input.cityNedToEcef[i];
    const knnI32 = new Int32Array(C * input.neighborLimit);
    const kMax = Math.min(input.neighborLimit, input.kSelectedNeighbor);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < input.neighborLimit; k += 1) {
        knnI32[c * input.neighborLimit + k] =
          k < kMax
            ? input.knnSelectedBySector[c * input.neighborLimit + k]
            : -1;
      }
    }

    const ensureBuf = (
      cur: GPUBuffer | null,
      curCap: number,
      needed: number,
      usage: number,
    ): { buf: GPUBuffer; cap: number; changed: boolean } => {
      const size = Math.max(16, needed);
      if (cur && curCap >= size)
        return { buf: cur, cap: curCap, changed: false };
      cur?.destroy();
      return {
        buf: device.createBuffer({ size, usage }),
        cap: size,
        changed: true,
      };
    };

    const rMat = ensureBuf(
      gpuPool.matBuf,
      gpuPool.matCap,
      matF32.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rRim = ensureBuf(
      gpuPool.rimBuf,
      gpuPool.rimCap,
      rimAlpha.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rKnn = ensureBuf(
      gpuPool.knnBuf,
      gpuPool.knnCap,
      knnI32.byteLength,
      BUF.STORAGE | BUF.COPY_DST,
    );
    const rOut = ensureBuf(
      gpuPool.outBuf,
      gpuPool.outCap,
      totalRays * 16,
      BUF.STORAGE | BUF.COPY_SRC,
    );
    const rRead = ensureBuf(
      gpuPool.readBuf,
      gpuPool.readCap,
      totalRays * 16,
      BUF.MAP_READ | BUF.COPY_DST,
    );

    const anyChanged =
      rMat.changed ||
      rRim.changed ||
      rKnn.changed ||
      rOut.changed ||
      !gpuPool.bg;
    gpuPool.matBuf = rMat.buf;
    gpuPool.matCap = rMat.cap;
    gpuPool.rimBuf = rRim.buf;
    gpuPool.rimCap = rRim.cap;
    gpuPool.knnBuf = rKnn.buf;
    gpuPool.knnCap = rKnn.cap;
    gpuPool.outBuf = rOut.buf;
    gpuPool.outCap = rOut.cap;
    gpuPool.readBuf = rRead.buf;
    gpuPool.readCap = rRead.cap;

    device.queue.writeBuffer(rMat.buf, 0, matF32);
    device.queue.writeBuffer(
      rRim.buf,
      0,
      rimAlpha.buffer,
      rimAlpha.byteOffset,
      rimAlpha.byteLength,
    );
    device.queue.writeBuffer(rKnn.buf, 0, knnI32);

    if (anyChanged) {
      gpuPool.bg = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: rMat.buf } },
          { binding: 1, resource: { buffer: rRim.buf } },
          { binding: 2, resource: { buffer: rKnn.buf } },
          { binding: 3, resource: { buffer: rOut.buf } },
        ],
      });
    }

    const sharedEnc = gpuFramework?.getActiveCommandEncoder?.() ?? null;
    const enc = sharedEnc ?? device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, gpuPool.bg as GPUBindGroup);
    pass.dispatchWorkgroups(Math.ceil(totalRays / 64));
    pass.end();
    gpuFramework?.setGpuResource?.("coneSubclippedEcef", {
      gpuBuffer: rOut.buf,
      byteLength: totalRays * 16,
    });
    if (!readback && sharedEnc) {
      return new Float32Array(0);
    }
    if (readback) {
      enc.copyBufferToBuffer(rOut.buf, 0, rRead.buf, 0, totalRays * 16);
    }
    if (sharedEnc) {
      await gpuFramework?.endGpuIsland?.();
    } else {
      device.queue.submit([enc.finish()]);
    }
    if (!readback) {
      return new Float32Array(0);
    }

    await rRead.buf.mapAsync(MAP_READ);
    const out = new Float32Array(
      rRead.buf.getMappedRange(0, totalRays * 16),
    ).slice();
    rRead.buf.unmap();
    return out;
  }

  function runWebGl2(
    input: ConeFastSubclipInput,
    rimAlpha: Float32Array,
  ): Float32Array | null {
    const ctx = ensureWebGl2();
    if (!ctx) return null;
    const { gl: g, prog, fbo } = ctx;
    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const L = input.neighborLimit;

    const matF32 = new Float32Array(C * 16);
    for (let i = 0; i < C * 16; i += 1) matF32[i] = input.cityNedToEcef[i];
    const knnI32 = new Int32Array(C * L);
    const kMax = Math.min(L, input.kSelectedNeighbor);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < L; k += 1) {
        knnI32[c * L + k] =
          k < kMax ? input.knnSelectedBySector[c * L + k] : -1;
      }
    }

    const mkTex = (
      w: number,
      h: number,
      fmt: number,
      type: number,
      data: ArrayBufferView | null,
    ) => {
      const t = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, t);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texImage2D(
        g.TEXTURE_2D,
        0,
        fmt,
        w,
        h,
        0,
        fmt === g.R32I ? g.RED_INTEGER : g.RGBA,
        type,
        data,
      );
      return t;
    };

    const texMat = mkTex(4, C, g.RGBA32F, g.FLOAT, matF32);
    const texRim = mkTex(N, C, g.RGBA32F, g.FLOAT, rimAlpha);
    const texKnn = mkTex(L, C, g.R32I, g.INT, knnI32);
    const texOut = mkTex(N, C, g.RGBA32F, g.FLOAT, null);

    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.framebufferTexture2D(
      g.FRAMEBUFFER,
      g.COLOR_ATTACHMENT0,
      g.TEXTURE_2D,
      texOut,
      0,
    );
    g.viewport(0, 0, N, C);
    g.useProgram(prog);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, texMat);
    g.uniform1i(g.getUniformLocation(prog, "u_cityMatrices"), 0);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, texRim);
    g.uniform1i(g.getUniformLocation(prog, "u_coneFinalEcef"), 1);
    g.activeTexture(g.TEXTURE2);
    g.bindTexture(g.TEXTURE_2D, texKnn);
    g.uniform1i(g.getUniformLocation(prog, "u_knnSelectedBySector"), 2);
    g.uniform1i(g.getUniformLocation(prog, "u_cityCount"), C);
    g.uniform1i(g.getUniformLocation(prog, "u_azimuthCount"), N);
    g.uniform1i(g.getUniformLocation(prog, "u_neighborLimit"), L);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    const out = new Float32Array(C * N * 4);
    g.readPixels(0, 0, N, C, g.RGBA, g.FLOAT, out);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.deleteTexture(texMat);
    g.deleteTexture(texRim);
    g.deleteTexture(texKnn);
    g.deleteTexture(texOut);
    return out;
  }

  return {
    async run(profile, input, options) {
      if (
        input.cityCount < 2 ||
        input.azimuthSampleCount <= 0 ||
        input.kSelectedNeighbor <= 0
      ) {
        return new Float32Array(input.coneFinalEcef);
      }
      const rimAlpha = packRimAlpha(
        input.coneFinalEcef,
        input.coneAlphaByRay,
        input.cityCount,
        input.azimuthSampleCount,
      );
      if (profile === "webgpu") {
        const res = await runWebGpu(input, rimAlpha, options?.readback ?? true);
        if (res) return res;
      } else if (profile === "webgl2") {
        const res = runWebGl2(input, rimAlpha);
        if (res) return res;
      }
      return computeConeFastSubclip(input).coneFinalEcef;
    },
    dispose() {
      gpuPool.matBuf?.destroy();
      gpuPool.rimBuf?.destroy();
      gpuPool.knnBuf?.destroy();
      gpuPool.outBuf?.destroy();
      gpuPool.readBuf?.destroy();
      gpuPool = {
        matBuf: null,
        matCap: 0,
        rimBuf: null,
        rimCap: 0,
        knnBuf: null,
        knnCap: 0,
        outBuf: null,
        outCap: 0,
        readBuf: null,
        readCap: 0,
        bg: null,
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
