/**
 * @module src/workers/smoke/smoke-perf-5000
 * Browser E2E B2 benchmark hook (__swPerf5000Smoke).
 */

import {
  buildPerf5000Dataset,
  summarizePerfProfile,
} from "../../compute/benchmarks/perf-5000-bench.js";
import { createGpuFastSubclipRunner } from "../../compute/generators/cone-fast-subclip/gpu-runner.js";
import { createGpuFlatJunctionRunner } from "../../compute/generators/cone-flat-junction/gpu-runner.js";
import { createGpuFlatJunctionDualRingRunner } from "../../compute/generators/cone-flat-junction-dual-ring/gpu-runner.js";
import { createGpuConeGeometryRunner } from "../../compute/generators/cone-geometry/gpu-runner.js";
import coneO7Frag from "../../compute/generators/cone-intersections-o7/shaders/webgl2.frag?raw";
import coneO7Wgsl from "../../compute/generators/cone-intersections-o7/shaders/webgpu.wgsl?raw";
import { createGpuSeamStitchRunner } from "../../compute/generators/cone-seam-stitch/gpu-runner.js";
import { buildStaticCityMatrices } from "../../compute/generators/static-city-matrices/generator.js";
import { createGpuFrameworkService } from "../../compute/gpuFramework/index.js";
import {
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../compute/gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../../contracts/index.js";

export function installPerf5000Smoke(): void {
  (
    window as unknown as {
      __swPerf5000Smoke: () => Promise<{
        cityCount: number;
        edgeCount: number;
        sampledYearsCount: number;
        webgpu: ReturnType<typeof summarizePerfProfile>;
        webgl2: ReturnType<typeof summarizePerfProfile>;
      }>;
    }
  ).__swPerf5000Smoke = async () => {
    const ds = buildPerf5000Dataset(42);
    const C = ds.cityCount;
    const N = 72;
    const kMax = 12;

    const tStatic0 = performance.now();
    const cityNedToEcef = buildStaticCityMatrices(
      ds.cityLonLatRadians,
      EARTH_RADIUS_METERS,
    );
    const staticCityFramesMs = performance.now() - tStatic0;
    const medianOf = (values: readonly number[]): number => {
      const s = [...values].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length === 0
        ? 0
        : s.length % 2 === 1
          ? (s[m] ?? 0)
          : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
    };
    const matrices32 = new Float32Array(cityNedToEcef);
    const knnK = new Int32Array(C * kMax);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < kMax; k += 1) {
        knnK[c * kMax + k] = (c + k + 1) % C;
      }
    }

    // Pre-build 1 representative rim buffer for 5000 cities (360k vec4s = 5.76 MB)
    const rimBufData = new Float32Array(C * N * 4);
    for (let c = 0; c < C; c += 1) {
      const cx = matrices32[c * 16 + 12];
      const cy = matrices32[c * 16 + 13];
      const cz = matrices32[c * 16 + 14];
      const nx = matrices32[c * 16 + 0];
      const ny = matrices32[c * 16 + 1];
      const nz = matrices32[c * 16 + 2];
      const ex = matrices32[c * 16 + 4];
      const ey = matrices32[c * 16 + 5];
      const ez = matrices32[c * 16 + 6];
      for (let a = 0; a < N; a += 1) {
        const az = (a / N) * Math.PI * 2;
        const ca = Math.cos(az);
        const sa = Math.sin(az);
        const idx = (c * N + a) * 4;
        rimBufData[idx + 0] = cx + (nx * ca + ex * sa) * 50_000;
        rimBufData[idx + 1] = cy + (ny * ca + ey * sa) * 50_000;
        rimBufData[idx + 2] = cz + (nz * ca + ez * sa) * 50_000;
        rimBufData[idx + 3] = 1;
      }
    }

    let webgpuSummary = summarizePerfProfile(
      "webgpu",
      0,
      [0, 0, 0, 0, 0],
      false,
    );
    if ("gpu" in navigator) {
      const device = await resolveSharedWebGpuDevice();
      if (device) {
        const tCold0 = performance.now();
        const matBuf = device.createBuffer({
          size: matrices32.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(matBuf, 0, matrices32);
        const rimBuf = device.createBuffer({
          size: rimBufData.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(rimBuf, 0, rimBufData);
        const knnBuf = device.createBuffer({
          size: knnK.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(knnBuf, 0, knnK);
        const tOutBuf = device.createBuffer({
          size: C * N * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const o7Pipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: coneO7Wgsl }),
            entryPoint: "main",
          },
        });
        const o7Bg = device.createBindGroup({
          layout: o7Pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: matBuf } },
            { binding: 1, resource: { buffer: rimBuf } },
            { binding: 2, resource: { buffer: knnBuf } },
            { binding: 3, resource: { buffer: tOutBuf } },
          ],
        });

        const dispatchOnce = async () => {
          const enc = device.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(o7Pipe);
          pass.setBindGroup(0, o7Bg);
          pass.dispatchWorkgroups(Math.ceil((C * N) / 64));
          pass.end();
          device.queue.submit([enc.finish()]);
          await device.queue.onSubmittedWorkDone();
        };

        await dispatchOnce();
        const coldStartMs = performance.now() - tCold0;
        await dispatchOnce(); // uncounted warmup

        const runsMs: number[] = [];
        for (let r = 0; r < 5; r += 1) {
          const t0 = performance.now();
          await dispatchOnce();
          runsMs.push(performance.now() - t0);
        }

        matBuf.destroy();
        rimBuf.destroy();
        knnBuf.destroy();
        tOutBuf.destroy();
        webgpuSummary = summarizePerfProfile(
          "webgpu",
          coldStartMs,
          runsMs,
          true,
          {
            "static-city-frames": staticCityFramesMs,
            "cone-intersections-o7": medianOf(runsMs),
          },
        );
      }
    }

    // WebGL2 benchmark (1 cold start, 1 warmup, 5 measured runs)
    const gl = resolveSharedWebGl2Context();
    if (!gl) throw new Error("WebGL2 unavailable");
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("EXT_color_buffer_float unavailable");
    }

    const tGlCold0 = performance.now();
    const makeTex = (
      internalFmt: number,
      w: number,
      h: number,
      fmt: number,
      type: number,
      data: ArrayBufferView | null,
    ) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, type, data);
      return t;
    };

    const matTex = makeTex(gl.RGBA32F, 4, C, gl.RGBA, gl.FLOAT, matrices32);
    const rimTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, rimBufData);
    const knnTex = makeTex(gl.R32I, kMax, C, gl.RED_INTEGER, gl.INT, knnK);
    const outTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outTex,
      0,
    );

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) throw new Error("WebGL2 alloc failed");
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, coneO7Frag);
    gl.compileShader(fs);
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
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

    const syncPixel = new Float32Array(4);
    const runGlOnce = () => {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, syncPixel);
    };

    runGlOnce();
    const glColdStartMs = performance.now() - tGlCold0;
    runGlOnce(); // uncounted warmup

    const glRunsMs: number[] = [];
    for (let r = 0; r < 5; r += 1) {
      const t0 = performance.now();
      runGlOnce();
      glRunsMs.push(performance.now() - t0);
    }

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(matTex);
    gl.deleteTexture(rimTex);
    gl.deleteTexture(knnTex);
    gl.deleteTexture(outTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    const webgl2Summary = summarizePerfProfile(
      "webgl2",
      glColdStartMs,
      glRunsMs,
      true,
      {
        "static-city-frames": staticCityFramesMs,
        "cone-intersections-o7": medianOf(glRunsMs),
      },
    );

    const extraAlpha = new Float32Array(C * N).fill(1.0);
    extraAlpha.fill(0.0, 0, N);
    const extraUvs = new Float32Array(C * N * 2);
    const extraModes = new Uint8Array(C * N);
    const wgFw = webgpuSummary.supported
      ? createGpuFrameworkService("webgpu", "production")
      : null;
    const glFw = createGpuFrameworkService("webgl2", "production");
    const wgGeomRunner = wgFw ? createGpuConeGeometryRunner(wgFw) : null;
    const wgSubclipRunner = wgFw ? createGpuFastSubclipRunner(wgFw) : null;
    const wgFlatRunner = wgFw ? createGpuFlatJunctionRunner(wgFw) : null;
    const wgDualRunner = wgFw
      ? createGpuFlatJunctionDualRingRunner(wgFw)
      : null;
    const wgSeamRunner = wgFw ? createGpuSeamStitchRunner(wgFw) : null;
    const glGeomRunner = createGpuConeGeometryRunner(glFw);
    const glSubclipRunner = createGpuFastSubclipRunner(glFw);
    const glFlatRunner = createGpuFlatJunctionRunner(glFw);
    const glDualRunner = createGpuFlatJunctionDualRingRunner(glFw);
    const glSeamRunner = createGpuSeamStitchRunner(glFw);
    const measureMedian = async (
      fn: () => Promise<unknown>,
    ): Promise<number> => {
      await fn();
      const times: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const t0 = performance.now();
        await fn();
        times.push(performance.now() - t0);
      }
      return medianOf(times);
    };

    const tPaysZero = new Float32Array(C * 72);
    tPaysZero.fill(0.15);
    const geomIn = {
      cityCount: C,
      cityNedToEcef: matrices32,
      rawConeRimEcef: rimBufData,
      coneAlphaByRay: extraAlpha,
      tPaysRadians: tPaysZero,
      coneRestrictionMode: "countries-and-cones" as const,
      azimuthSampleCount: N,
    };
    const subclipIn = {
      cityCount: C,
      azimuthSampleCount: N,
      cityNedToEcef: matrices32,
      coneAlphaByRay: extraAlpha,
      coneFinalEcef: rimBufData,
      knnSelectedBySector: knnK,
      neighborLimit: kMax,
      kSelectedNeighbor: kMax,
    };
    const pisteAIn = { ...subclipIn };
    const pisteBIn = {
      ...subclipIn,
      coneModeIndexByRay: extraModes,
      coneUvs: extraUvs,
    };
    const seamIn = {
      ...pisteBIn,
      rawConeRimEcef: rimBufData,
      baseIndexBuffer: new Uint32Array(0),
      tPaysRadians: tPaysZero,
      coneRestrictionMode: "countries-and-cones" as const,
    };

    const wgslExtra: Record<string, number> = {};
    if (
      webgpuSummary.supported &&
      wgFw &&
      wgGeomRunner &&
      wgSubclipRunner &&
      wgFlatRunner
    ) {
      wgslExtra["cone-geometry"] = await measureMedian(() =>
        wgGeomRunner.run("webgpu", geomIn),
      );
      wgslExtra["cone-fast-subclip"] = await measureMedian(() =>
        wgSubclipRunner.run("webgpu", subclipIn),
      );
      wgslExtra["cone-flat-junction"] = await measureMedian(() =>
        wgFlatRunner.run("webgpu", pisteAIn),
      );
      if (wgDualRunner) {
        wgslExtra["cone-flat-junction-dual-ring"] = await measureMedian(() =>
          wgDualRunner.run("webgpu", pisteBIn),
        );
      }
      if (wgSeamRunner) {
        wgslExtra["cone-seam-stitch"] = await measureMedian(() =>
          wgSeamRunner.run("webgpu", seamIn),
        );
      }
      wgslExtra["gpu-island-chain"] = await measureMedian(async () => {
        wgFw.beginGpuIsland?.();
        try {
          await wgSubclipRunner.run("webgpu", subclipIn, { readback: false });
          await wgFlatRunner.run("webgpu", pisteAIn);
        } finally {
          await wgFw.endGpuIsland?.();
          wgFw.clearGpuResources?.();
        }
      });
    }
    const glExtra: Record<string, number> = {
      "cone-geometry": await measureMedian(() =>
        glGeomRunner.run("webgl2", geomIn),
      ),
      "cone-fast-subclip": await measureMedian(() =>
        glSubclipRunner.run("webgl2", subclipIn),
      ),
      "cone-flat-junction": await measureMedian(() =>
        glFlatRunner.run("webgl2", pisteAIn),
      ),
      "cone-flat-junction-dual-ring": await measureMedian(() =>
        glDualRunner.run("webgl2", pisteBIn),
      ),
      "cone-seam-stitch": await measureMedian(() =>
        glSeamRunner.run("webgl2", seamIn),
      ),
    };
    wgGeomRunner?.dispose();
    wgSubclipRunner?.dispose();
    wgFlatRunner?.dispose();
    wgDualRunner?.dispose();
    wgSeamRunner?.dispose();
    wgFw?.dispose();
    glGeomRunner.dispose();
    glSubclipRunner.dispose();
    glFlatRunner.dispose();
    glDualRunner.dispose();
    glSeamRunner.dispose();
    glFw.dispose();

    return {
      cityCount: C,
      edgeCount: ds.edges.length,
      sampledYearsCount: ds.sampledYears.length,
      webgpu: {
        ...webgpuSummary,
        perGeneratorMedianMs: {
          ...(webgpuSummary.perGeneratorMedianMs ?? {}),
          ...wgslExtra,
        },
      },
      webgl2: {
        ...webgl2Summary,
        perGeneratorMedianMs: {
          ...(webgl2Summary.perGeneratorMedianMs ?? {}),
          ...glExtra,
        },
      },
    };
  };
}
