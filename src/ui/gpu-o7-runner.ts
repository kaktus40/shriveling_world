/**
 * @module src/ui/gpu-o7-runner
 * GPU-first executor for `cone-intersections-o7` (`REQ-GEN-016`) supporting
 * WebGPU compute (`webgpu.wgsl`) and WebGL2 RGBA32F fragment (`webgl2.frag`),
 * with automatic fallback when a browser context lacks a backend.
 */

import type { ConeIntersectionsInput } from "../compute/generators/cone-intersections-exhaustive/generator.js";
import { computeConeIntersectionsO7 } from "../compute/generators/cone-intersections-o7/generator.js";
import webgl2FragSource from "../compute/generators/cone-intersections-o7/shaders/webgl2.frag?raw";
import webgpuWgslSource from "../compute/generators/cone-intersections-o7/shaders/webgpu.wgsl?raw";
import type { ComputeProfile } from "../contracts/index.js";

const WEBGL2_VERT_SOURCE = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

export interface GpuO7Runner {
  run(
    profile: ComputeProfile,
    input: ConeIntersectionsInput,
  ): Promise<Float32Array>;
  dispose(): void;
}

interface WebGpuState {
  device: GPUDevice;
  pipeline: GPUComputePipeline;
  cityMatricesBuf: GPUBuffer | null;
  cityMatricesCap: number;
  rawRimBuf: GPUBuffer | null;
  rawRimCap: number;
  knnBuf: GPUBuffer | null;
  knnCap: number;
  outBuf: GPUBuffer | null;
  stagingBuf: GPUBuffer | null;
  outCap: number;
}

interface WebGl2State {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  fbo: WebGLFramebuffer;
  cityTex: WebGLTexture;
  rimTex: WebGLTexture;
  knnTex: WebGLTexture;
  outTex: WebGLTexture;
  outWidth: number;
  outHeight: number;
  rgbaReadBuf: Float32Array;
  uCityMatrices: WebGLUniformLocation | null;
  uRawConeRimEcef: WebGLUniformLocation | null;
  uKnnSelectedBySector: WebGLUniformLocation | null;
  uCityCount: WebGLUniformLocation | null;
  uAzimuthCount: WebGLUniformLocation | null;
  uNeighborLimit: WebGLUniformLocation | null;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to create WebGL2 shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? "unknown";
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return shader;
}

function packCityMatricesF32(
  src: Float32Array | Float64Array,
  dst?: Float32Array,
): Float32Array {
  if (src instanceof Float32Array) return src;
  const out =
    dst && dst.length === src.length ? dst : new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 1) {
    out[i] = src[i];
  }
  return out;
}

/** Creates a reusable GPU O7 intersection runner for the interactive viewport. */
export function createGpuO7Runner(): GpuO7Runner {
  let webgpuInitPromise: Promise<WebGpuState | null> | null = null;
  let webgpuState: WebGpuState | null = null;
  let webgl2State: WebGl2State | null = null;
  let webgl2Unavailable = false;
  let cachedCityMatricesF32: Float32Array | null = null;
  let cachedCityMatricesSrc: Float32Array | Float64Array | null = null;
  let packedRimScratch: Float32Array | null = null;

  function getCityMatricesF32(src: Float32Array | Float64Array): Float32Array {
    if (src instanceof Float32Array) return src;
    if (cachedCityMatricesSrc !== src || !cachedCityMatricesF32) {
      cachedCityMatricesF32 = packCityMatricesF32(src);
      cachedCityMatricesSrc = src;
    }
    return cachedCityMatricesF32;
  }

  function getRawRimForGpu(input: ConeIntersectionsInput): Float32Array {
    if (!input.ignoreSteeperEngulfed || !input.coneAlphaByRay) {
      return input.rawConeRimEcef;
    }
    const rim = input.rawConeRimEcef;
    if (!packedRimScratch || packedRimScratch.length !== rim.length) {
      packedRimScratch = new Float32Array(rim.length);
    }
    packedRimScratch.set(rim);
    const alphas = input.coneAlphaByRay;
    const count = Math.min(alphas.length, (rim.length / 4) | 0);
    for (let i = 0; i < count; i += 1) {
      packedRimScratch[i * 4 + 3] = alphas[i];
    }
    return packedRimScratch;
  }

  async function ensureWebGpu(): Promise<WebGpuState | null> {
    if (webgpuState) return webgpuState;
    if (webgpuInitPromise) return webgpuInitPromise;
    webgpuInitPromise = (async () => {
      if (
        typeof navigator === "undefined" ||
        !("gpu" in navigator) ||
        !navigator.gpu
      ) {
        return null;
      }
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      const module = device.createShaderModule({ code: webgpuWgslSource });
      const pipeline = device.createComputePipeline({
        layout: "auto",
        compute: { module, entryPoint: "main" },
      });
      webgpuState = {
        device,
        pipeline,
        cityMatricesBuf: null,
        cityMatricesCap: 0,
        rawRimBuf: null,
        rawRimCap: 0,
        knnBuf: null,
        knnCap: 0,
        outBuf: null,
        stagingBuf: null,
        outCap: 0,
      };
      return webgpuState;
    })().catch(() => null);
    return webgpuInitPromise;
  }

  function ensureWebGl2(): WebGl2State | null {
    if (webgl2State) return webgl2State;
    if (webgl2Unavailable) return null;
    try {
      const canvas =
        typeof OffscreenCanvas !== "undefined"
          ? new OffscreenCanvas(1, 1)
          : document.createElement("canvas");
      const gl = canvas.getContext("webgl2", {
        antialias: false,
        depth: false,
        stencil: false,
      }) as WebGL2RenderingContext | null;
      if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
        webgl2Unavailable = true;
        return null;
      }
      const vs = compileShader(gl, gl.VERTEX_SHADER, WEBGL2_VERT_SOURCE);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, webgl2FragSource);
      const program = gl.createProgram();
      if (!program) throw new Error("Failed to create WebGL2 program");
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(program) ?? "unknown";
        gl.deleteProgram(program);
        throw new Error(`WebGL2 link error: ${info}`);
      }

      const vao = gl.createVertexArray();
      const fbo = gl.createFramebuffer();
      const cityTex = gl.createTexture();
      const rimTex = gl.createTexture();
      const knnTex = gl.createTexture();
      const outTex = gl.createTexture();
      if (!vao || !fbo || !cityTex || !rimTex || !knnTex || !outTex) {
        throw new Error("Failed to allocate WebGL2 resources");
      }

      for (const tex of [cityTex, rimTex, knnTex, outTex]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }

      webgl2State = {
        canvas,
        gl,
        program,
        vao,
        fbo,
        cityTex,
        rimTex,
        knnTex,
        outTex,
        outWidth: 0,
        outHeight: 0,
        rgbaReadBuf: new Float32Array(0),
        uCityMatrices: gl.getUniformLocation(program, "u_cityMatrices"),
        uRawConeRimEcef: gl.getUniformLocation(program, "u_rawConeRimEcef"),
        uKnnSelectedBySector: gl.getUniformLocation(
          program,
          "u_knnSelectedBySector",
        ),
        uCityCount: gl.getUniformLocation(program, "u_cityCount"),
        uAzimuthCount: gl.getUniformLocation(program, "u_azimuthCount"),
        uNeighborLimit: gl.getUniformLocation(program, "u_neighborLimit"),
      };
      return webgl2State;
    } catch {
      webgl2Unavailable = true;
      return null;
    }
  }

  async function runWebGpu(
    state: WebGpuState,
    input: ConeIntersectionsInput,
  ): Promise<Float32Array> {
    const { device, pipeline } = state;
    const cityF32 = getCityMatricesF32(input.cityNedToEcef);
    const totalRays = input.cityCount * input.azimuthSampleCount;

    const cityBytes = cityF32.byteLength;
    const rimBytes = input.rawConeRimEcef.byteLength;
    const knnBytes = input.knnSelectedBySector.byteLength;
    const outBytes = totalRays * 4;

    if (!state.cityMatricesBuf || state.cityMatricesCap < cityBytes) {
      state.cityMatricesBuf?.destroy();
      state.cityMatricesBuf = device.createBuffer({
        size: Math.max(16, cityBytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      state.cityMatricesCap = cityBytes;
    }
    if (!state.rawRimBuf || state.rawRimCap < rimBytes) {
      state.rawRimBuf?.destroy();
      state.rawRimBuf = device.createBuffer({
        size: Math.max(16, rimBytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      state.rawRimCap = rimBytes;
    }
    if (!state.knnBuf || state.knnCap < knnBytes) {
      state.knnBuf?.destroy();
      state.knnBuf = device.createBuffer({
        size: Math.max(16, knnBytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      state.knnCap = knnBytes;
    }
    if (!state.outBuf || !state.stagingBuf || state.outCap < outBytes) {
      state.outBuf?.destroy();
      state.stagingBuf?.destroy();
      state.outBuf = device.createBuffer({
        size: Math.max(16, outBytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      state.stagingBuf = device.createBuffer({
        size: Math.max(16, outBytes),
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      state.outCap = outBytes;
    }

    device.queue.writeBuffer(
      state.cityMatricesBuf,
      0,
      cityF32.buffer,
      cityF32.byteOffset,
      cityBytes,
    );
    const rimData = getRawRimForGpu(input);
    device.queue.writeBuffer(
      state.rawRimBuf,
      0,
      rimData.buffer,
      rimData.byteOffset,
      rimBytes,
    );
    device.queue.writeBuffer(
      state.knnBuf,
      0,
      input.knnSelectedBySector.buffer,
      input.knnSelectedBySector.byteOffset,
      knnBytes,
    );

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: state.cityMatricesBuf } },
        { binding: 1, resource: { buffer: state.rawRimBuf } },
        { binding: 2, resource: { buffer: state.knnBuf } },
        { binding: 3, resource: { buffer: state.outBuf } },
      ],
    });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.max(1, Math.ceil(totalRays / 64)));
    pass.end();
    encoder.copyBufferToBuffer(state.outBuf, 0, state.stagingBuf, 0, outBytes);
    device.queue.submit([encoder.finish()]);

    await state.stagingBuf.mapAsync(GPUMapMode.READ, 0, outBytes);
    const mapped = new Float32Array(
      state.stagingBuf.getMappedRange(0, outBytes),
    );
    const result = new Float32Array(mapped);
    state.stagingBuf.unmap();
    return result;
  }

  function runWebGl2(
    state: WebGl2State,
    input: ConeIntersectionsInput,
  ): Float32Array {
    const { gl } = state;
    const { cityCount, azimuthSampleCount, neighborLimit } = input;
    const cityF32 = getCityMatricesF32(input.cityNedToEcef);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.cityTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      4,
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      cityF32,
    );

    const rimData = getRawRimForGpu(input);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, state.rimTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      azimuthSampleCount,
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      rimData,
    );

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, state.knnTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32I,
      Math.max(1, neighborLimit),
      cityCount,
      0,
      gl.RED_INTEGER,
      gl.INT,
      input.knnSelectedBySector,
    );

    if (
      state.outWidth !== azimuthSampleCount ||
      state.outHeight !== cityCount
    ) {
      state.outWidth = azimuthSampleCount;
      state.outHeight = cityCount;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, state.outTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        azimuthSampleCount,
        cityCount,
        0,
        gl.RGBA,
        gl.FLOAT,
        null,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        state.outTex,
        0,
      );
      state.rgbaReadBuf = new Float32Array(azimuthSampleCount * cityCount * 4);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.fbo);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      webgl2Unavailable = true;
      return computeConeIntersectionsO7(input).tConesMeters;
    }

    gl.viewport(0, 0, azimuthSampleCount, cityCount);
    gl.useProgram(state.program);
    gl.uniform1i(state.uCityMatrices, 0);
    gl.uniform1i(state.uRawConeRimEcef, 1);
    gl.uniform1i(state.uKnnSelectedBySector, 2);
    gl.uniform1i(state.uCityCount, cityCount);
    gl.uniform1i(state.uAzimuthCount, azimuthSampleCount);
    gl.uniform1i(state.uNeighborLimit, neighborLimit);

    gl.bindVertexArray(state.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(
      0,
      0,
      azimuthSampleCount,
      cityCount,
      gl.RGBA,
      gl.FLOAT,
      state.rgbaReadBuf,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const totalRays = cityCount * azimuthSampleCount;
    const result = new Float32Array(totalRays);
    for (let i = 0; i < totalRays; i += 1) {
      result[i] = state.rgbaReadBuf[i * 4];
    }
    return result;
  }

  return {
    async run(
      profile: ComputeProfile,
      input: ConeIntersectionsInput,
    ): Promise<Float32Array> {
      if (input.cityCount === 0 || input.azimuthSampleCount === 0) {
        return new Float32Array(0);
      }
      if (profile === "webgpu") {
        const gpu = await ensureWebGpu();
        if (gpu) {
          return runWebGpu(gpu, input);
        }
      }
      if (profile === "webgpu" || profile === "webgl2") {
        const glState = ensureWebGl2();
        if (glState) {
          return runWebGl2(glState, input);
        }
      }
      return computeConeIntersectionsO7(input).tConesMeters;
    },

    dispose(): void {
      if (webgpuState) {
        webgpuState.cityMatricesBuf?.destroy();
        webgpuState.rawRimBuf?.destroy();
        webgpuState.knnBuf?.destroy();
        webgpuState.outBuf?.destroy();
        webgpuState.stagingBuf?.destroy();
        webgpuState.device.destroy();
        webgpuState = null;
      }
      if (webgl2State) {
        const { gl } = webgl2State;
        gl.deleteTexture(webgl2State.cityTex);
        gl.deleteTexture(webgl2State.rimTex);
        gl.deleteTexture(webgl2State.knnTex);
        gl.deleteTexture(webgl2State.outTex);
        gl.deleteFramebuffer(webgl2State.fbo);
        gl.deleteVertexArray(webgl2State.vao);
        gl.deleteProgram(webgl2State.program);
        webgl2State = null;
      }
      cachedCityMatricesF32 = null;
      cachedCityMatricesSrc = null;
    },
  };
}
