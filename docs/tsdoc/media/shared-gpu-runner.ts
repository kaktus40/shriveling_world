/**
 * @module src/compute/gpuFramework/shared-gpu-runner
 * Canonical shared GPU context resolution, WebGL2 shader compilation, and
 * WebGPU buffer pooling helpers used by GPU-accelerated generators so they
 * reuse `gpuFramework`'s single `GPUDevice` / `WebGL2RenderingContext` instead
 * of creating independent contexts (`AGENTS.md` single-orchestrator &
 * gpuFramework rule).
 */

import type { GpuFrameworkService } from "../../contracts/index.js";

/** Standard `#version 300 es` fullscreen-quad vertex shader for GPGPU passes. */
export const FULLSCREEN_QUAD_VERT_300_ES = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0)
);
void main() { gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0); }
`;

let standaloneWebGpuDevice: GPUDevice | null = null;
let standaloneWebGl2Context: WebGL2RenderingContext | null = null;

/**
 * Resolves the shared `GPUDevice` owned by `gpuFramework` when available,
 * falling back to a single lazily-cached process-wide device only for
 * standalone test/benchmark invocations without an orchestrator.
 */
export async function resolveSharedWebGpuDevice(
  gpuFramework?: GpuFrameworkService,
): Promise<GPUDevice | null> {
  if (gpuFramework?.getWebGpuDevice) {
    return await gpuFramework.getWebGpuDevice();
  }
  if (standaloneWebGpuDevice) {
    return standaloneWebGpuDevice;
  }
  if (typeof navigator === "undefined" || !("gpu" in navigator)) {
    return null;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    standaloneWebGpuDevice = await adapter.requestDevice();
    return standaloneWebGpuDevice;
  } catch {
    return null;
  }
}

/**
 * Resolves the shared `WebGL2RenderingContext` owned by `gpuFramework` when
 * available, falling back to a single lazily-cached OffscreenCanvas/canvas
 * context only for standalone test/benchmark invocations without an orchestrator.
 */
export function resolveSharedWebGl2Context(
  gpuFramework?: GpuFrameworkService,
): WebGL2RenderingContext | null {
  if (gpuFramework?.getWebGl2Context) {
    return gpuFramework.getWebGl2Context();
  }
  if (standaloneWebGl2Context) {
    return standaloneWebGl2Context;
  }
  try {
    let gl: WebGL2RenderingContext | null = null;
    if (typeof OffscreenCanvas !== "undefined") {
      gl = new OffscreenCanvas(1, 1).getContext("webgl2");
    } else if (typeof document !== "undefined") {
      gl = document.createElement("canvas").getContext("webgl2");
    }
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
      return null;
    }
    standaloneWebGl2Context = gl;
    return standaloneWebGl2Context;
  } catch {
    return null;
  }
}

/**
 * Compiles and links a WebGL2 vertex + fragment shader pair, throwing a
 * descriptive error on compile/link failure.
 */
export function compileWebGl2Program(
  gl: WebGL2RenderingContext,
  vertSource: string,
  fragSource: string,
): WebGLProgram {
  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error("Failed to create WebGL2 shader");
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "unknown error";
      gl.deleteShader(shader);
      throw new Error(`WebGL2 shader compile failed: ${log}`);
    }
    return shader;
  };

  const vert = compile(gl.VERTEX_SHADER, vertSource);
  const frag = compile(gl.FRAGMENT_SHADER, fragSource);
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    throw new Error("Failed to create WebGL2 program");
  }
  gl.attachShader(prog, vert);
  gl.attachShader(prog, frag);
  gl.linkProgram(prog);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? "unknown link error";
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link failed: ${log}`);
  }
  return prog;
}

/**
 * Grows-only `GPUBuffer` allocator helper returning `{ buffer, capacity, resized }`.
 */
export function ensureWebGpuBuffer(
  device: GPUDevice,
  current: GPUBuffer | null,
  currentCap: number,
  neededBytes: number,
  usage: number,
): { buffer: GPUBuffer; capacity: number; resized: boolean } {
  const aligned = Math.max(16, Math.ceil(neededBytes / 16) * 16);
  if (current && currentCap >= aligned) {
    return { buffer: current, capacity: currentCap, resized: false };
  }
  current?.destroy();
  const buffer = device.createBuffer({ size: aligned, usage });
  return { buffer, capacity: aligned, resized: true };
}
