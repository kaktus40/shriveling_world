/**
 * @module src/workers/smoke/smoke-cone-parity
 * Browser E2E B3 cone parity benchmark hook (__swConeParityBenchSmoke).
 */

import {
  buildSyntheticIrregularConeScenario,
  compareConeIntersections,
} from "../../compute/benchmarks/cone-parity-bench.js";
import { computeConeIntersectionsExhaustive } from "../../compute/generators/cone-intersections-exhaustive/generator.js";
import coneExhaustiveFrag from "../../compute/generators/cone-intersections-exhaustive/shaders/webgl2.frag?raw";
import coneExhaustiveWgsl from "../../compute/generators/cone-intersections-exhaustive/shaders/webgpu.wgsl?raw";
import coneO7Frag from "../../compute/generators/cone-intersections-o7/shaders/webgl2.frag?raw";
import coneO7Wgsl from "../../compute/generators/cone-intersections-o7/shaders/webgpu.wgsl?raw";
import {
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../compute/gpuFramework/shared-gpu-runner.js";
import { createWebGpuFramework } from "../../compute/gpuFramework/webgpu/index.js";
import type { GeneratorManifest } from "../../contracts/index.js";

export function installConeParitySmoke(): void {
  (
    window as unknown as {
      __swConeParityBenchSmoke: () => Promise<{
        webgpuSupported: boolean;
        webgpuMismatches: number;
        webgpuMaxErr: number;
        webgpuExhaustiveMs: number;
        webgpuO7Ms: number;
        webgl2Mismatches: number;
        webgl2MaxErr: number;
        webgl2ExhaustiveMs: number;
        webgl2O7Ms: number;
      }>;
    }
  ).__swConeParityBenchSmoke = async () => {
    const scenario = buildSyntheticIrregularConeScenario(20, 72, 10, 42);
    const C = scenario.cityCount;
    const N = scenario.azimuthSampleCount;
    const matrices32 = new Float32Array(scenario.cityNedToEcef);
    const cpuRef = computeConeIntersectionsExhaustive({
      cityCount: C,
      cityNedToEcef: scenario.cityNedToEcef,
      rawConeRimEcef: scenario.rawConeRimEcef,
      knnSelectedBySector: scenario.knnSelectedBySector,
      neighborLimit: scenario.neighborLimit,
      kSelectedNeighbor: scenario.kSelectedNeighbor,
      azimuthSampleCount: N,
    });

    const kMax = Math.min(scenario.kSelectedNeighbor, scenario.neighborLimit);
    const knnK = new Int32Array(C * kMax);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < kMax; k += 1) {
        knnK[c * kMax + k] =
          scenario.knnSelectedBySector[c * scenario.neighborLimit + k];
      }
    }

    let webgpuSupported = false;
    let webgpuMismatches = 0;
    let webgpuMaxErr = 0;
    let webgpuExhaustiveMs = 0;
    let webgpuO7Ms = 0;

    const device = await resolveSharedWebGpuDevice();
    if (device) {
      webgpuSupported = true;
      const gpu = createWebGpuFramework("test", { device });
      try {
        gpu.createStorageBuffer(
          "cityMatrices",
          matrices32.byteLength,
          matrices32,
        );
        gpu.createStorageBuffer(
          "rawConeRimEcef",
          scenario.rawConeRimEcef.byteLength,
          scenario.rawConeRimEcef,
        );
        gpu.createStorageBuffer("knnSelectedBySector", knnK.byteLength, knnK);
        const outHandle = gpu.createStorageBuffer("tConesMeters", C * N * 4);

        const makeManifest = (id: string): GeneratorManifest => ({
          id,
          version: "1.0.0",
          kind: "gpu",
          ownerModule: `src/compute/generators/${id}/index.ts`,
          inputs: [],
          outputs: [],
          dependencies: [],
          bindings: [
            {
              name: "cityMatrices",
              access: "read",
              format: "mat4x4<f32>",
              location: "gpu",
              bindingIndex: 0,
            },
            {
              name: "rawConeRimEcef",
              access: "read",
              format: "vec4<f32>",
              location: "gpu",
              bindingIndex: 1,
            },
            {
              name: "knnSelectedBySector",
              access: "read",
              format: "i32",
              location: "gpu",
              bindingIndex: 2,
            },
            {
              name: "tConesMeters",
              access: "write",
              format: "f32",
              location: "gpu",
              bindingIndex: 3,
            },
          ],
          scopes: ["on-demand"],
          sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
          numeric: { units: "meters", precision: "f32", tolerance: 1e-2 },
          triggers: ["rawConeRimEcef"],
          validation: [],
        });

        const launchEx = gpu.compileFromBindingManifest(
          makeManifest("cone-intersections-exhaustive"),
          coneExhaustiveWgsl,
        );
        const launchO7 = gpu.compileFromBindingManifest(
          makeManifest("cone-intersections-o7"),
          coneO7Wgsl,
        );

        await launchEx(C * N);
        webgpuExhaustiveMs = Math.max(0.001, gpu.getLastComputeTimingMs());
        const exBytes = await gpu.readbackInTestMode?.(outHandle);
        if (!exBytes) throw new Error("WebGPU exhaustive readback failed");
        const exF32 = new Float32Array(
          exBytes.buffer,
          exBytes.byteOffset,
          exBytes.byteLength / 4,
        );
        const parityEx = compareConeIntersections(
          cpuRef.tConesMeters,
          exF32,
          100.0,
        );

        await launchO7(C * N);
        webgpuO7Ms = Math.max(0.001, gpu.getLastComputeTimingMs());
        const o7Bytes = await gpu.readbackInTestMode?.(outHandle);
        if (!o7Bytes) throw new Error("WebGPU O7 readback failed");
        const o7F32 = new Float32Array(
          o7Bytes.buffer,
          o7Bytes.byteOffset,
          o7Bytes.byteLength / 4,
        );
        const parityO7 = compareConeIntersections(exF32, o7F32, 1e-2);
        webgpuMismatches = parityEx.mismatches + parityO7.mismatches;
        webgpuMaxErr = Math.max(
          parityEx.maxErrorMeters,
          parityO7.maxErrorMeters,
        );
      } finally {
        gpu.dispose();
      }
    }

    const gl = resolveSharedWebGl2Context();
    if (!gl) throw new Error("WebGL2 unavailable");
    gl.getExtension("EXT_color_buffer_float");

    const matTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      4,
      C,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const rimTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, rimTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      N,
      C,
      0,
      gl.RGBA,
      gl.FLOAT,
      scenario.rawConeRimEcef,
    );

    const knnTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, knnTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32I,
      kMax,
      C,
      0,
      gl.RED_INTEGER,
      gl.INT,
      knnK,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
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

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outTex,
      0,
    );

    const runGlPass = (fragSrc: string) => {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) throw new Error("WebGL2 shader alloc failed");
      gl.shaderSource(
        vs,
        `#version 300 es
        const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
        void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
      );
      gl.compileShader(vs);
      gl.shaderSource(fs, fragSrc);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        throw new Error(`WebGL2 frag error: ${gl.getShaderInfoLog(fs)}`);
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, matTex);
      gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, rimTex);
      gl.uniform1i(gl.getUniformLocation(prog, "u_rawConeRimEcef"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, knnTex);
      gl.uniform1i(gl.getUniformLocation(prog, "u_knnSelectedBySector"), 2);
      gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), C);
      gl.uniform1i(gl.getUniformLocation(prog, "u_azimuthCount"), N);
      gl.uniform1i(gl.getUniformLocation(prog, "u_neighborLimit"), kMax);
      gl.viewport(0, 0, N, C);

      const t0 = performance.now();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();
      const ms = Math.max(0.001, performance.now() - t0);

      const rgba = new Float32Array(C * N * 4);
      gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, rgba);
      const out = new Float32Array(C * N);
      for (let i = 0; i < C * N; i += 1) {
        out[i] = rgba[i * 4];
      }
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return { ms, out };
    };

    const glEx = runGlPass(coneExhaustiveFrag);
    const glO7 = runGlPass(coneO7Frag);
    const glParityEx = compareConeIntersections(
      cpuRef.tConesMeters,
      glEx.out,
      100.0,
    );
    const glParityO7 = compareConeIntersections(glEx.out, glO7.out, 1e-2);

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteTexture(rimTex);
    gl.deleteTexture(knnTex);

    return {
      webgpuSupported,
      webgpuMismatches,
      webgpuMaxErr,
      webgpuExhaustiveMs,
      webgpuO7Ms,
      webgl2Mismatches: glParityEx.mismatches + glParityO7.mismatches,
      webgl2MaxErr: Math.max(
        glParityEx.maxErrorMeters,
        glParityO7.maxErrorMeters,
      ),
      webgl2ExhaustiveMs: glEx.ms,
      webgl2O7Ms: glO7.ms,
    };
  };
}
