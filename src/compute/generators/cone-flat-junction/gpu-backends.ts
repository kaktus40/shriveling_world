/**
 * @module src/compute/generators/cone-flat-junction/gpu-backends
 * Shared WebGPU compute and WebGL2 MRT backend helpers for `cone-flat-junction`
 * (`REQ-GEN-030`) and `cone-flat-junction-dual-ring` (`REQ-GEN-031`).
 */

import type { GpuFrameworkService } from "../../../contracts/index.js";
import {
  compileWebGl2Program,
  ensureWebGpuBuffer,
  FULLSCREEN_QUAD_VERT_300_ES,
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";

const BUF = typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage : null;
const GPU_BUF_STORAGE = BUF ? BUF.STORAGE : 0x0080;
const GPU_BUF_COPY_DST = BUF ? BUF.COPY_DST : 0x0008;
const GPU_BUF_COPY_SRC = BUF ? BUF.COPY_SRC : 0x0004;
const GPU_BUF_MAP_READ = BUF ? BUF.MAP_READ : 0x0001;
const GPU_MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

import pisteBWebgl2Frag from "../cone-flat-junction-dual-ring/shaders/webgl2.frag?raw";
import pisteBWebgpuWgsl from "../cone-flat-junction-dual-ring/shaders/webgpu.wgsl?raw";
import pisteAWebgl2Frag from "./shaders/webgl2.frag?raw";
import pisteAWebgpuWgsl from "./shaders/webgpu.wgsl?raw";

interface GlProgramBundle {
  program: WebGLProgram;
  uCity: WebGLUniformLocation | null;
  uRim: WebGLUniformLocation | null;
  uKnn: WebGLUniformLocation | null;
  uCityCount: WebGLUniformLocation | null;
  uN: WebGLUniformLocation | null;
  uLimit: WebGLUniformLocation | null;
}

export interface FlatJunctionBackendContext {
  runWebGpu(
    mode: "pisteA" | "pisteB",
    cityNedToEcef: Float32Array | Float64Array,
    coneAlphaByRay: Float32Array,
    knnSelectedBySector: Int32Array,
    rimAlpha: Float32Array,
    C: number,
    N: number,
  ): Promise<{ out0: Float32Array; out1: Float32Array } | null>;
  runWebGl2(
    mode: "pisteA" | "pisteB",
    cityNedToEcef: Float32Array | Float64Array,
    rimAlpha: Float32Array,
    knnSelectedBySector: Int32Array,
    C: number,
    N: number,
    limit: number,
  ): { out0: Float32Array; out1: Float32Array } | null;
  dispose(): void;
}

export function hasAnyFlatCity(
  coneAlphaByRay: Float32Array,
  cityCount: number,
  N: number,
): boolean {
  for (let c = 0; c < cityCount; c += 1) {
    if ((coneAlphaByRay[c * N] ?? 1) <= 1e-4) return true;
  }
  return false;
}

export function packRimAlpha(
  coneFinalEcef: Float32Array,
  coneAlphaByRay: Float32Array,
  C: number,
  N: number,
): Float32Array {
  const out = new Float32Array(C * N * 4);
  for (let c = 0; c < C; c += 1) {
    for (let r = 0; r < N; r += 1) {
      const idx = c * N + r;
      const src = idx * 4;
      out[src + 0] = coneFinalEcef[src + 0];
      out[src + 1] = coneFinalEcef[src + 1];
      out[src + 2] = coneFinalEcef[src + 2];
      out[src + 3] = coneAlphaByRay[idx] ?? 1;
    }
  }
  return out;
}

function packMatricesF32(src: Float32Array | Float64Array): Float32Array {
  if (src instanceof Float32Array) return src;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 1) out[i] = src[i];
  return out;
}

/** Creates reusable WebGPU and WebGL2 MRT backend dispatchers for flat-junction kernels. */
export function createFlatJunctionBackends(
  gpuFramework?: GpuFrameworkService,
): FlatJunctionBackendContext {
  let glState: {
    gl: WebGL2RenderingContext;
    vao: WebGLVertexArrayObject;
    fbo: WebGLFramebuffer;
    cityTex: WebGLTexture;
    rimTex: WebGLTexture;
    knnTex: WebGLTexture;
    out0: WebGLTexture;
    out1: WebGLTexture;
    pisteA: GlProgramBundle;
    pisteB: GlProgramBundle;
  } | null = null;
  let glUnavailable = false;
  let gpuPromise: Promise<{
    device: GPUDevice;
    pisteAPipe: GPUComputePipeline;
    pisteBPipe: GPUComputePipeline;
  } | null> | null = null;

  let gpuPool: {
    matBuf: GPUBuffer | null;
    matCap: number;
    alphaBuf: GPUBuffer | null;
    alphaCap: number;
    knnBuf: GPUBuffer | null;
    knnCap: number;
    rimBuf: GPUBuffer | null;
    rimCap: number;
    midBuf: GPUBuffer | null;
    midCap: number;
    outGpu: GPUBuffer | null;
    outGpuCap: number;
    stg0: GPUBuffer | null;
    stg0Cap: number;
    stg1: GPUBuffer | null;
    stg1Cap: number;
    bgA: GPUBindGroup | null;
    bgB: GPUBindGroup | null;
    lastMatSrc: Float32Array | Float64Array | null;
    lastKnnSrc: Int32Array | null;
    lastKnnLen: number;
  } = {
    matBuf: null,
    matCap: 0,
    alphaBuf: null,
    alphaCap: 0,
    knnBuf: null,
    knnCap: 0,
    rimBuf: null,
    rimCap: 0,
    midBuf: null,
    midCap: 0,
    outGpu: null,
    outGpuCap: 0,
    stg0: null,
    stg0Cap: 0,
    stg1: null,
    stg1Cap: 0,
    bgA: null,
    bgB: null,
    lastMatSrc: null,
    lastKnnSrc: null,
    lastKnnLen: 0,
  };

  async function ensureWebGpu() {
    if (gpuPromise) return gpuPromise;
    gpuPromise = (async () => {
      try {
        const device = await resolveSharedWebGpuDevice(gpuFramework);
        if (!device) return null;
        const pisteAPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: pisteAWebgpuWgsl }),
            entryPoint: "main",
          },
        });
        const pisteBPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: pisteBWebgpuWgsl }),
            entryPoint: "main",
          },
        });
        return { device, pisteAPipe, pisteBPipe };
      } catch {
        return null;
      }
    })();
    return gpuPromise;
  }

  function compileBundle(
    gl: WebGL2RenderingContext,
    fragSrc: string,
  ): GlProgramBundle {
    const program = compileWebGl2Program(
      gl,
      FULLSCREEN_QUAD_VERT_300_ES,
      fragSrc,
    );
    return {
      program,
      uCity: gl.getUniformLocation(program, "u_cityMatrices"),
      uRim: gl.getUniformLocation(program, "u_rawConeRimEcef"),
      uKnn: gl.getUniformLocation(program, "u_knnSelectedBySector"),
      uCityCount: gl.getUniformLocation(program, "u_cityCount"),
      uN: gl.getUniformLocation(program, "u_azimuthCount"),
      uLimit: gl.getUniformLocation(program, "u_neighborLimit"),
    };
  }

  function ensureGl() {
    if (glUnavailable) return null;
    if (glState) return glState;
    try {
      const gl = resolveSharedWebGl2Context(gpuFramework);
      if (!gl) {
        glUnavailable = true;
        return null;
      }
      const vao = gl.createVertexArray();
      const fbo = gl.createFramebuffer();
      const cityTex = gl.createTexture();
      const rimTex = gl.createTexture();
      const knnTex = gl.createTexture();
      const out0 = gl.createTexture();
      const out1 = gl.createTexture();
      if (!vao || !fbo || !cityTex || !rimTex || !knnTex || !out0 || !out1) {
        glUnavailable = true;
        return null;
      }
      for (const tex of [cityTex, rimTex, knnTex, out0, out1]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      glState = {
        gl,
        vao,
        fbo,
        cityTex,
        rimTex,
        knnTex,
        out0,
        out1,
        pisteA: compileBundle(gl, pisteAWebgl2Frag),
        pisteB: compileBundle(gl, pisteBWebgl2Frag),
      };
      return glState;
    } catch {
      glUnavailable = true;
      return null;
    }
  }

  return {
    async runWebGpu(
      mode,
      cityNedToEcef,
      coneAlphaByRay,
      knnSelectedBySector,
      rimAlpha,
      C,
      N,
    ) {
      const gpu = await ensureWebGpu();
      if (!gpu) return null;
      const { device } = gpu;
      const pipe = mode === "pisteA" ? gpu.pisteAPipe : gpu.pisteBPipe;
      const totalRays = C * N;
      const matByteLen = C * 16 * 4;
      const rMat = ensureWebGpuBuffer(
        device,
        gpuPool.matBuf,
        gpuPool.matCap,
        matByteLen,
        GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
      );
      const rAlpha = ensureWebGpuBuffer(
        device,
        gpuPool.alphaBuf,
        gpuPool.alphaCap,
        coneAlphaByRay.byteLength,
        GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
      );
      const rKnn = ensureWebGpuBuffer(
        device,
        gpuPool.knnBuf,
        gpuPool.knnCap,
        knnSelectedBySector.byteLength,
        GPU_BUF_STORAGE | GPU_BUF_COPY_DST,
      );
      const rRim = ensureWebGpuBuffer(
        device,
        gpuPool.rimBuf,
        gpuPool.rimCap,
        rimAlpha.byteLength,
        GPU_BUF_STORAGE | GPU_BUF_COPY_DST | GPU_BUF_COPY_SRC,
      );
      const rMid = ensureWebGpuBuffer(
        device,
        gpuPool.midBuf,
        gpuPool.midCap,
        totalRays * 16,
        GPU_BUF_STORAGE | GPU_BUF_COPY_SRC,
      );
      const rOutGpu =
        mode === "pisteB"
          ? ensureWebGpuBuffer(
              device,
              gpuPool.outGpu,
              gpuPool.outGpuCap,
              totalRays * 16,
              GPU_BUF_STORAGE | GPU_BUF_COPY_SRC,
            )
          : null;
      const rStg0 = ensureWebGpuBuffer(
        device,
        gpuPool.stg0,
        gpuPool.stg0Cap,
        totalRays * 16,
        GPU_BUF_MAP_READ | GPU_BUF_COPY_DST,
      );
      const rStg1 = ensureWebGpuBuffer(
        device,
        gpuPool.stg1,
        gpuPool.stg1Cap,
        totalRays * 16,
        GPU_BUF_MAP_READ | GPU_BUF_COPY_DST,
      );

      const bufResized =
        rMat.resized ||
        rAlpha.resized ||
        rKnn.resized ||
        rRim.resized ||
        rMid.resized ||
        Boolean(rOutGpu?.resized);
      if (bufResized) {
        gpuPool.bgA = null;
        gpuPool.bgB = null;
      }

      gpuPool.matBuf = rMat.buffer;
      gpuPool.matCap = rMat.capacity;
      gpuPool.alphaBuf = rAlpha.buffer;
      gpuPool.alphaCap = rAlpha.capacity;
      gpuPool.knnBuf = rKnn.buffer;
      gpuPool.knnCap = rKnn.capacity;
      gpuPool.rimBuf = rRim.buffer;
      gpuPool.rimCap = rRim.capacity;
      gpuPool.midBuf = rMid.buffer;
      gpuPool.midCap = rMid.capacity;
      if (rOutGpu) {
        gpuPool.outGpu = rOutGpu.buffer;
        gpuPool.outGpuCap = rOutGpu.capacity;
      }
      gpuPool.stg0 = rStg0.buffer;
      gpuPool.stg0Cap = rStg0.capacity;
      gpuPool.stg1 = rStg1.buffer;
      gpuPool.stg1Cap = rStg1.capacity;

      const matBuf = rMat.buffer;
      const alphaBuf = rAlpha.buffer;
      const knnBuf = rKnn.buffer;
      const rimBuf = rRim.buffer;
      const midBuf = rMid.buffer;
      const outGpu = rOutGpu?.buffer ?? null;
      const stg0 = rStg0.buffer;
      const stg1 = rStg1.buffer;

      if (rMat.resized || gpuPool.lastMatSrc !== cityNedToEcef) {
        const matF32 = packMatricesF32(cityNedToEcef);
        device.queue.writeBuffer(matBuf, 0, matF32);
        gpuPool.lastMatSrc = cityNedToEcef;
      }
      device.queue.writeBuffer(alphaBuf, 0, coneAlphaByRay);
      if (
        rKnn.resized ||
        gpuPool.lastKnnSrc !== knnSelectedBySector ||
        gpuPool.lastKnnLen !== knnSelectedBySector.length
      ) {
        device.queue.writeBuffer(knnBuf, 0, knnSelectedBySector);
        gpuPool.lastKnnSrc = knnSelectedBySector;
        gpuPool.lastKnnLen = knnSelectedBySector.length;
      }
      const sharedRim =
        gpuFramework?.getGpuResource?.("coneSubclippedEcef")?.gpuBuffer ?? null;
      if (!sharedRim) {
        device.queue.writeBuffer(rimBuf, 0, rimAlpha);
      }
      let bg = mode === "pisteA" ? gpuPool.bgA : gpuPool.bgB;
      if (!bg) {
        const entries: GPUBindGroupEntry[] = [
          { binding: 0, resource: { buffer: matBuf } },
          { binding: 1, resource: { buffer: alphaBuf } },
          { binding: 2, resource: { buffer: knnBuf } },
          { binding: 3, resource: { buffer: rimBuf } },
          { binding: 4, resource: { buffer: midBuf } },
        ];
        if (outGpu) entries.push({ binding: 5, resource: { buffer: outGpu } });
        bg = device.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries,
        });
        if (mode === "pisteA") gpuPool.bgA = bg;
        else gpuPool.bgB = bg;
      }
      const sharedEnc = gpuFramework?.getActiveCommandEncoder?.() ?? null;
      const enc = sharedEnc ?? device.createCommandEncoder();
      if (sharedRim) {
        enc.copyBufferToBuffer(sharedRim, 0, rimBuf, 0, totalRays * 16);
      }
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(totalRays / 64));
      pass.end();
      if (mode === "pisteA") {
        enc.copyBufferToBuffer(rimBuf, 0, stg0, 0, totalRays * 16);
        enc.copyBufferToBuffer(midBuf, 0, stg1, 0, totalRays * 16);
      } else if (outGpu) {
        enc.copyBufferToBuffer(midBuf, 0, stg0, 0, totalRays * 16);
        enc.copyBufferToBuffer(outGpu, 0, stg1, 0, totalRays * 16);
      }
      if (sharedEnc) {
        await gpuFramework?.endGpuIsland?.();
      } else {
        device.queue.submit([enc.finish()]);
      }
      await Promise.all([
        stg0.mapAsync(GPU_MAP_READ),
        stg1.mapAsync(GPU_MAP_READ),
      ]);
      const out0 = new Float32Array(
        stg0.getMappedRange(0, totalRays * 16),
      ).slice();
      const out1 = new Float32Array(
        stg1.getMappedRange(0, totalRays * 16),
      ).slice();
      stg0.unmap();
      stg1.unmap();
      return { out0, out1 };
    },

    runWebGl2(mode, cityNedToEcef, rimAlpha, knnSelectedBySector, C, N, limit) {
      const st = ensureGl();
      if (!st) return null;
      const { gl } = st;
      const bundle = mode === "pisteA" ? st.pisteA : st.pisteB;
      gl.bindVertexArray(st.vao);
      gl.useProgram(bundle.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, st.cityTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        4,
        C,
        0,
        gl.RGBA,
        gl.FLOAT,
        packMatricesF32(cityNedToEcef),
      );
      gl.uniform1i(bundle.uCity, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, st.rimTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        N,
        C,
        0,
        gl.RGBA,
        gl.FLOAT,
        rimAlpha,
      );
      gl.uniform1i(bundle.uRim, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, st.knnTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32I,
        Math.max(1, limit),
        C,
        0,
        gl.RED_INTEGER,
        gl.INT,
        knnSelectedBySector,
      );
      gl.uniform1i(bundle.uKnn, 2);
      gl.uniform1i(bundle.uCityCount, C);
      gl.uniform1i(bundle.uN, N);
      gl.uniform1i(bundle.uLimit, limit);
      for (const tex of [st.out0, st.out1]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA32F,
          N,
          C,
          0,
          gl.RGBA,
          gl.FLOAT,
          null,
        );
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, st.fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        st.out0,
        0,
      );
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT1,
        gl.TEXTURE_2D,
        st.out1,
        0,
      );
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
      ) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return null;
      }
      gl.viewport(0, 0, N, C);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const out0 = new Float32Array(C * N * 4);
      const out1 = new Float32Array(C * N * 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, out0);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, out1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { out0, out1 };
    },

    dispose() {
      gpuPool.matBuf?.destroy();
      gpuPool.alphaBuf?.destroy();
      gpuPool.knnBuf?.destroy();
      gpuPool.rimBuf?.destroy();
      gpuPool.midBuf?.destroy();
      gpuPool.outGpu?.destroy();
      gpuPool.stg0?.destroy();
      gpuPool.stg1?.destroy();
      gpuPool = {
        matBuf: null,
        matCap: 0,
        alphaBuf: null,
        alphaCap: 0,
        knnBuf: null,
        knnCap: 0,
        rimBuf: null,
        rimCap: 0,
        midBuf: null,
        midCap: 0,
        outGpu: null,
        outGpuCap: 0,
        stg0: null,
        stg0Cap: 0,
        stg1: null,
        stg1Cap: 0,
        bgA: null,
        bgB: null,
        lastMatSrc: null,
        lastKnnSrc: null,
        lastKnnLen: 0,
      };
      if (glState) {
        const { gl } = glState;
        gl.deleteTexture(glState.cityTex);
        gl.deleteTexture(glState.rimTex);
        gl.deleteTexture(glState.knnTex);
        gl.deleteTexture(glState.out0);
        gl.deleteTexture(glState.out1);
        gl.deleteFramebuffer(glState.fbo);
        gl.deleteVertexArray(glState.vao);
        gl.deleteProgram(glState.pisteA.program);
        gl.deleteProgram(glState.pisteB.program);
        glState = null;
      }
    },
  };
}
