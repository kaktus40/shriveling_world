/**
 * @module src/ui/gpu-flat-junction-backends
 * Shared WebGPU compute and WebGL2 MRT backend helpers for `gpu-flat-junction-runner.ts`.
 */

import pisteAWebgl2Frag from "../compute/generators/cone-flat-junction/shaders/webgl2.frag?raw";
import pisteAWebgpuWgsl from "../compute/generators/cone-flat-junction/shaders/webgpu.wgsl?raw";
import pisteBWebgl2Frag from "../compute/generators/cone-flat-junction-dual-ring/shaders/webgl2.frag?raw";
import pisteBWebgpuWgsl from "../compute/generators/cone-flat-junction-dual-ring/shaders/webgpu.wgsl?raw";

const WEBGL2_VERT_SOURCE = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0)
);
void main() { gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0); }
`;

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
    const vBase = c * (N + 1);
    for (let r = 0; r < N; r += 1) {
      const src = (vBase + 1 + r) * 3;
      const dst = (c * N + r) * 4;
      out[dst + 0] = coneFinalEcef[src + 0];
      out[dst + 1] = coneFinalEcef[src + 1];
      out[dst + 2] = coneFinalEcef[src + 2];
      out[dst + 3] = coneAlphaByRay[c * N + r] ?? 1;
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
export function createFlatJunctionBackends(): FlatJunctionBackendContext {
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

  async function ensureWebGpu() {
    if (gpuPromise) return gpuPromise;
    gpuPromise = (async () => {
      if (typeof navigator === "undefined" || !("gpu" in navigator))
        return null;
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return null;
        const device = await adapter.requestDevice();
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
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) throw new Error("WebGL2 alloc failed");
    gl.shaderSource(vs, WEBGL2_VERT_SOURCE);
    gl.compileShader(vs);
    gl.shaderSource(fs, fragSrc);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "link failed");
    }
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
    if (typeof document === "undefined") {
      glUnavailable = true;
      return null;
    }
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2");
      if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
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
      const matF32 = packMatricesF32(cityNedToEcef);
      const totalRays = C * N;
      const matBuf = device.createBuffer({
        size: matF32.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      const alphaBuf = device.createBuffer({
        size: coneAlphaByRay.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      const knnBuf = device.createBuffer({
        size: knnSelectedBySector.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      const rimBuf = device.createBuffer({
        size: rimAlpha.byteLength,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_DST |
          (mode === "pisteA" ? GPUBufferUsage.COPY_SRC : 0),
      });
      const midBuf = device.createBuffer({
        size: totalRays * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      const outGpu =
        mode === "pisteB"
          ? device.createBuffer({
              size: totalRays * 16,
              usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
            })
          : null;
      const stg0 = device.createBuffer({
        size: totalRays * 16,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const stg1 = device.createBuffer({
        size: totalRays * 16,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(matBuf, 0, matF32);
      device.queue.writeBuffer(alphaBuf, 0, coneAlphaByRay);
      device.queue.writeBuffer(knnBuf, 0, knnSelectedBySector);
      device.queue.writeBuffer(rimBuf, 0, rimAlpha);
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: matBuf } },
        { binding: 1, resource: { buffer: alphaBuf } },
        { binding: 2, resource: { buffer: knnBuf } },
        { binding: 3, resource: { buffer: rimBuf } },
        { binding: 4, resource: { buffer: midBuf } },
      ];
      if (outGpu) entries.push({ binding: 5, resource: { buffer: outGpu } });
      const bg = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries,
      });
      const enc = device.createCommandEncoder();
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
      device.queue.submit([enc.finish()]);
      await Promise.all([
        stg0.mapAsync(GPUMapMode.READ),
        stg1.mapAsync(GPUMapMode.READ),
      ]);
      const out0 = new Float32Array(stg0.getMappedRange()).slice();
      const out1 = new Float32Array(stg1.getMappedRange()).slice();
      stg0.unmap();
      stg1.unmap();
      matBuf.destroy();
      alphaBuf.destroy();
      knnBuf.destroy();
      rimBuf.destroy();
      midBuf.destroy();
      outGpu?.destroy();
      stg0.destroy();
      stg1.destroy();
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
