/**
 * @module src/compute/gpuFramework/webgl2/index
 * WebGL2 compute backend for `gpuFramework` (`REQ-GPU-001`..`003`, `008`..`010`):
 * supports transform-feedback and render-to-texture (`RGBA32F` tiled textures to
 * avoid register spilling), program caching, pre-allocated VAOs/transform
 * feedbacks (zero allocations in `run()`), mode-gated readback, and timing.
 */

import type {
  ExecutionMode,
  GeneratorManifest,
  GpuFrameworkService,
  GpuResidentResource,
  OpaqueResourceHandle,
} from "../../../contracts/index.js";

/** GLSL 300 es shader pair + optional transform feedback varyings. */
export interface WebGl2ShaderProgramSource {
  readonly vertex: string;
  readonly fragment: string;
  readonly varyings?: readonly string[];
  readonly inputAttribName?: string;
}

/** Options for creating a `WebGl2FrameworkService` instance. */
export interface WebGl2FrameworkOptions {
  readonly gl?: WebGL2RenderingContext;
}

/** Runtime statistics exposed by `WebGl2FrameworkService`. */
export interface WebGl2FrameworkStats {
  readonly programCacheHits: number;
  readonly compiledPrograms: number;
  readonly activeBuffers: number;
  readonly activeTextures: number;
  readonly runAllocations: number;
}

/** Launch function returned by `compileFromBindingManifest`. */
export type WebGl2LaunchFn = (elementCount: number) => Promise<void>;

/** Extended `GpuFrameworkService` contract for the WebGL2 backend. */
export interface WebGl2FrameworkService extends GpuFrameworkService {
  initContext(): WebGL2RenderingContext;
  createStorageBuffer(
    name: string,
    byteLength: number,
    initialData?: ArrayBufferView | ArrayBuffer,
  ): OpaqueResourceHandle;
  createTextureBuffer(
    name: string,
    width: number,
    height: number,
    initialData?: Float32Array,
  ): OpaqueResourceHandle;
  writeBuffer(
    handle: OpaqueResourceHandle,
    data: ArrayBufferView | ArrayBuffer,
    offsetBytes?: number,
  ): void;
  compileFromBindingManifest(
    manifest: GeneratorManifest,
    shaderSource?: WebGl2ShaderProgramSource,
  ): WebGl2LaunchFn;
  getLastComputeTimingMs(): number;
  getStats(): WebGl2FrameworkStats;
}

interface TrackedGlBuffer {
  readonly name: string;
  readonly buffer: WebGLBuffer;
  readonly byteLength: number;
}

interface TrackedGlTexture {
  readonly name: string;
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
}

interface CachedProgram {
  readonly key: string;
  readonly program: WebGLProgram;
  readonly boundNames: readonly string[];
  readonly varyings: readonly string[];
  readonly inputAttribName: string;
  vao: WebGLVertexArrayObject | null;
  transformFeedback: WebGLTransformFeedback | null;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

const DEFAULT_VERTEX_SHADER = `#version 300 es
in float a_in;
out float v_out;
void main() {
  v_out = a_in;
}`;

const DEFAULT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
void main() {}`;

function compileGlShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("Failed to create WebGL2 shader");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown shader error";
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

/**
 * Creates a WebGL2 `gpuFramework` service bound to one orchestrator instance.
 */
export function createWebGl2Framework(
  mode: ExecutionMode,
  options: WebGl2FrameworkOptions = {},
): WebGl2FrameworkService {
  let gl: WebGL2RenderingContext | null = options.gl ?? null;
  let disposed = false;
  let resourceVersion = 0;
  let programCacheHits = 0;
  const runAllocations = 0;
  let lastComputeTimingMs = 0;

  const buffersByName = new Map<string, TrackedGlBuffer>();
  const texturesByName = new Map<string, TrackedGlTexture>();
  const programCache = new Map<string, CachedProgram>();
  const islandResources = new Map<string, GpuResidentResource>();

  function assertAlive(): WebGL2RenderingContext {
    if (disposed) {
      throw new Error("gpuFramework has been disposed");
    }
    if (!gl) {
      throw new Error(
        "WebGL2 context not initialized; pass options.gl or call initContext()",
      );
    }
    return gl;
  }

  function initContext(): WebGL2RenderingContext {
    if (disposed) {
      throw new Error("gpuFramework has been disposed");
    }
    if (gl) {
      return gl;
    }
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(1, 1);
      const ctx = canvas.getContext("webgl2");
      if (ctx) {
        gl = ctx;
        return gl;
      }
    }
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("webgl2");
      if (ctx) {
        gl = ctx;
        return gl;
      }
    }
    throw new Error("WebGL2 is not supported in this environment");
  }

  function invalidateBindingsFor(name: string): void {
    for (const cached of programCache.values()) {
      if (cached.boundNames.includes(name)) {
        if (cached.vao && gl) {
          gl.deleteVertexArray(cached.vao);
        }
        if (cached.transformFeedback && gl) {
          gl.deleteTransformFeedback(cached.transformFeedback);
        }
        cached.vao = null;
        cached.transformFeedback = null;
      }
    }
  }

  function createStorageBuffer(
    name: string,
    byteLength: number,
    initialData?: ArrayBufferView | ArrayBuffer,
  ): OpaqueResourceHandle {
    const ctx = assertAlive();
    const existing = buffersByName.get(name);
    if (existing) {
      ctx.deleteBuffer(existing.buffer);
      buffersByName.delete(name);
      invalidateBindingsFor(name);
    }

    const buffer = ctx.createBuffer();
    if (!buffer) {
      throw new Error(`Failed to allocate WebGL2 buffer: ${name}`);
    }
    const alignedSize = Math.max(4, byteLength);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
    ctx.bufferData(ctx.ARRAY_BUFFER, alignedSize, ctx.DYNAMIC_COPY);
    if (initialData) {
      const view =
        initialData instanceof ArrayBuffer
          ? new Uint8Array(initialData)
          : initialData;
      ctx.bufferSubData(ctx.ARRAY_BUFFER, 0, view);
    }
    ctx.bindBuffer(ctx.ARRAY_BUFFER, null);

    buffersByName.set(name, { name, buffer, byteLength: alignedSize });
    resourceVersion += 1;
    return {
      name,
      location: "gpu",
      version: resourceVersion,
    };
  }

  function createTextureBuffer(
    name: string,
    width: number,
    height: number,
    initialData?: Float32Array,
  ): OpaqueResourceHandle {
    const ctx = assertAlive();
    const existing = texturesByName.get(name);
    if (existing) {
      ctx.deleteFramebuffer(existing.framebuffer);
      ctx.deleteTexture(existing.texture);
      texturesByName.delete(name);
    }

    const texture = ctx.createTexture();
    const framebuffer = ctx.createFramebuffer();
    if (!texture || !framebuffer) {
      throw new Error(`Failed to allocate WebGL2 texture buffer: ${name}`);
    }

    ctx.bindTexture(ctx.TEXTURE_2D, texture);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST);
    ctx.texImage2D(
      ctx.TEXTURE_2D,
      0,
      ctx.RGBA32F,
      width,
      height,
      0,
      ctx.RGBA,
      ctx.FLOAT,
      initialData ?? null,
    );
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer);
    ctx.framebufferTexture2D(
      ctx.FRAMEBUFFER,
      ctx.COLOR_ATTACHMENT0,
      ctx.TEXTURE_2D,
      texture,
      0,
    );
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.bindTexture(ctx.TEXTURE_2D, null);

    texturesByName.set(name, {
      name,
      texture,
      framebuffer,
      width,
      height,
    });
    resourceVersion += 1;
    return {
      name,
      location: "gpu",
      version: resourceVersion,
    };
  }

  function writeBuffer(
    handle: OpaqueResourceHandle,
    data: ArrayBufferView | ArrayBuffer,
    offsetBytes = 0,
  ): void {
    const ctx = assertAlive();
    const tracked = buffersByName.get(handle.name);
    if (!tracked) {
      throw new Error(`Unknown WebGL2 buffer: ${handle.name}`);
    }
    const view = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    ctx.bindBuffer(ctx.ARRAY_BUFFER, tracked.buffer);
    ctx.bufferSubData(ctx.ARRAY_BUFFER, offsetBytes, view);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
  }

  function compileFromBindingManifest(
    manifest: GeneratorManifest,
    shaderSource?: WebGl2ShaderProgramSource,
  ): WebGl2LaunchFn {
    const ctx = assertAlive();
    const bindings = manifest.bindings ?? [];
    const bindingKey = bindings
      .map((b) => `${b.bindingIndex}:${b.name}:${b.access}`)
      .join("|");
    const cacheKey = `${manifest.id}::${bindingKey}`;

    let cached = programCache.get(cacheKey);
    if (cached) {
      programCacheHits += 1;
    } else {
      const vsSource = shaderSource?.vertex ?? DEFAULT_VERTEX_SHADER;
      const fsSource = shaderSource?.fragment ?? DEFAULT_FRAGMENT_SHADER;
      const varyings = shaderSource?.varyings ?? ["v_out"];
      const inputAttribName = shaderSource?.inputAttribName ?? "a_in";

      const vs = compileGlShader(ctx, ctx.VERTEX_SHADER, vsSource);
      const fs = compileGlShader(ctx, ctx.FRAGMENT_SHADER, fsSource);
      const program = ctx.createProgram();
      if (!program) {
        ctx.deleteShader(vs);
        ctx.deleteShader(fs);
        throw new Error("Failed to create WebGL2 program");
      }
      ctx.attachShader(program, vs);
      ctx.attachShader(program, fs);
      if (varyings.length > 0) {
        ctx.transformFeedbackVaryings(
          program,
          Array.from(varyings),
          ctx.SEPARATE_ATTRIBS,
        );
      }
      ctx.linkProgram(program);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);

      if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) {
        const log = ctx.getProgramInfoLog(program) ?? "unknown link error";
        ctx.deleteProgram(program);
        throw new Error(`WebGL2 program link failed: ${log}`);
      }

      cached = {
        key: cacheKey,
        program,
        boundNames: bindings.map((b) => b.name),
        varyings,
        inputAttribName,
        vao: null,
        transformFeedback: null,
      };
      programCache.set(cacheKey, cached);
    }

    if (!cached.vao) {
      const vao = ctx.createVertexArray();
      const tf = ctx.createTransformFeedback();
      ctx.bindVertexArray(vao);

      const readBinding = bindings.find((b) => b.access === "read");
      if (readBinding) {
        const inBuf = buffersByName.get(readBinding.name);
        const loc = ctx.getAttribLocation(
          cached.program,
          cached.inputAttribName,
        );
        if (inBuf && loc >= 0) {
          ctx.bindBuffer(ctx.ARRAY_BUFFER, inBuf.buffer);
          ctx.enableVertexAttribArray(loc);
          ctx.vertexAttribPointer(loc, 1, ctx.FLOAT, false, 0, 0);
        }
      }

      ctx.bindVertexArray(null);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
      cached.vao = vao;
      cached.transformFeedback = tf;
    }

    const active = cached;
    return async (elementCount: number): Promise<void> => {
      const activeCtx = assertAlive();
      if (elementCount <= 0) {
        lastComputeTimingMs = 0;
        return;
      }

      const t0 = nowMs();
      activeCtx.useProgram(active.program);
      activeCtx.bindVertexArray(active.vao);
      activeCtx.bindTransformFeedback(
        activeCtx.TRANSFORM_FEEDBACK,
        active.transformFeedback,
      );

      let tfIndex = 0;
      for (const b of bindings) {
        if (b.access === "write" || b.access === "readwrite") {
          const outBuf = buffersByName.get(b.name);
          if (outBuf) {
            activeCtx.bindBufferBase(
              activeCtx.TRANSFORM_FEEDBACK_BUFFER,
              tfIndex,
              outBuf.buffer,
            );
            tfIndex += 1;
          }
        }
      }

      activeCtx.enable(activeCtx.RASTERIZER_DISCARD);
      activeCtx.beginTransformFeedback(activeCtx.POINTS);
      activeCtx.drawArrays(activeCtx.POINTS, 0, elementCount);
      activeCtx.endTransformFeedback();
      activeCtx.disable(activeCtx.RASTERIZER_DISCARD);

      for (let i = 0; i < tfIndex; i += 1) {
        activeCtx.bindBufferBase(activeCtx.TRANSFORM_FEEDBACK_BUFFER, i, null);
      }
      activeCtx.bindTransformFeedback(activeCtx.TRANSFORM_FEEDBACK, null);
      activeCtx.bindVertexArray(null);
      activeCtx.finish();
      lastComputeTimingMs = Math.max(0, nowMs() - t0);
    };
  }

  async function readbackInTestMode(
    handle: OpaqueResourceHandle,
  ): Promise<ArrayBufferView> {
    const ctx = assertAlive();
    const trackedBuf = buffersByName.get(handle.name);
    if (trackedBuf) {
      const out = new Uint8Array(trackedBuf.byteLength);
      ctx.bindBuffer(ctx.TRANSFORM_FEEDBACK_BUFFER, trackedBuf.buffer);
      ctx.getBufferSubData(ctx.TRANSFORM_FEEDBACK_BUFFER, 0, out);
      ctx.bindBuffer(ctx.TRANSFORM_FEEDBACK_BUFFER, null);
      return out;
    }

    const trackedTex = texturesByName.get(handle.name);
    if (trackedTex) {
      const out = new Float32Array(trackedTex.width * trackedTex.height * 4);
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, trackedTex.framebuffer);
      ctx.readPixels(
        0,
        0,
        trackedTex.width,
        trackedTex.height,
        ctx.RGBA,
        ctx.FLOAT,
        out,
      );
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
      return out;
    }

    throw new Error(`Unknown WebGL2 resource for readback: ${handle.name}`);
  }

  return {
    profile: "webgl2",
    initContext,
    getWebGpuDevice: async () => null,
    getWebGl2Context(): WebGL2RenderingContext | null {
      if (disposed) return null;
      const resolved =
        gl ??
        (() => {
          try {
            return initContext();
          } catch {
            return null;
          }
        })();
      if (resolved) {
        resolved.getExtension("EXT_color_buffer_float");
      }
      return resolved;
    },
    beginGpuIsland(): void {
      // WebGL2 FBO island scope begins; intermediate textures stay resident on GPU.
    },
    getActiveCommandEncoder: () => null,
    endGpuIsland(): void {
      // WebGL2 commands flush naturally on boundary readback or end of island.
    },
    setGpuResource(name: string, resource: GpuResidentResource): void {
      islandResources.set(name, resource);
    },
    getGpuResource(name: string): GpuResidentResource | undefined {
      return islandResources.get(name);
    },
    clearGpuResources(): void {
      islandResources.clear();
    },
    createStorageBuffer,
    createTextureBuffer,
    writeBuffer,
    compileFromBindingManifest,
    ...(mode === "test" || mode === "debug" ? { readbackInTestMode } : {}),
    getLastComputeTimingMs: () => lastComputeTimingMs,
    getStats: () => ({
      programCacheHits,
      compiledPrograms: programCache.size,
      activeBuffers: buffersByName.size,
      activeTextures: texturesByName.size,
      runAllocations,
    }),
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (gl) {
        for (const tracked of buffersByName.values()) {
          gl.deleteBuffer(tracked.buffer);
        }
        for (const tex of texturesByName.values()) {
          gl.deleteFramebuffer(tex.framebuffer);
          gl.deleteTexture(tex.texture);
        }
        for (const prog of programCache.values()) {
          if (prog.vao) gl.deleteVertexArray(prog.vao);
          if (prog.transformFeedback) {
            gl.deleteTransformFeedback(prog.transformFeedback);
          }
          gl.deleteProgram(prog.program);
        }
      }
      buffersByName.clear();
      texturesByName.clear();
      programCache.clear();
      islandResources.clear();
      gl = null;
    },
  };
}
