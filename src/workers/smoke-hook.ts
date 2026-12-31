/**
 * @module src/workers/smoke-hook
 * Test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`) wiring the
 * module Worker `dataset.worker.ts` for Playwright E2E verification.
 */

import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { ThinEngine } from "@babylonjs/core/Engines/thinEngine.js";
import { Scene as BabylonScene } from "@babylonjs/core/scene.js";
import { Scene as ThreeScene, WebGLRenderer } from "three";
import {
  buildSyntheticIrregularConeScenario,
  compareConeIntersections,
} from "../compute/benchmarks/cone-parity-bench.js";
import { buildParity20Dataset } from "../compute/benchmarks/parity-20-campaign.js";
import {
  buildPerf5000Dataset,
  summarizePerfProfile,
} from "../compute/benchmarks/perf-5000-bench.js";
import { computeBorderRaycastTpays } from "../compute/generators/border-raycast-tpays/generator.js";
import tpaysWebGl2Frag from "../compute/generators/border-raycast-tpays/shaders/webgl2.frag?raw";
import tpaysWebGpuWgsl from "../compute/generators/border-raycast-tpays/shaders/webgpu.wgsl?raw";
import { computeConeIntersectionsExhaustive } from "../compute/generators/cone-intersections-exhaustive/generator.js";
import coneExhaustiveFrag from "../compute/generators/cone-intersections-exhaustive/shaders/webgl2.frag?raw";
import coneExhaustiveWgsl from "../compute/generators/cone-intersections-exhaustive/shaders/webgpu.wgsl?raw";
import coneO7Frag from "../compute/generators/cone-intersections-o7/shaders/webgl2.frag?raw";
import coneO7Wgsl from "../compute/generators/cone-intersections-o7/shaders/webgpu.wgsl?raw";
import { computeConeLengthAndKnnBase } from "../compute/generators/cone-length-knn-base/generator.js";
import knnBaseWebGl2Frag from "../compute/generators/cone-length-knn-base/shaders/webgl2.frag?raw";
import knnBaseWebGpuWgsl from "../compute/generators/cone-length-knn-base/shaders/webgpu.wgsl?raw";
import { computeCountryExtrusion } from "../compute/generators/country-extrusion/generator.js";
import countryExtrusionFrag from "../compute/generators/country-extrusion/shaders/webgl2.frag?raw";
import countryExtrusionWgsl from "../compute/generators/country-extrusion/shaders/webgpu.wgsl?raw";
import { projectCountryVertices } from "../compute/generators/country-projection/generator.js";
import countryProjectionFrag from "../compute/generators/country-projection/shaders/webgl2.frag?raw";
import countryProjectionWgsl from "../compute/generators/country-projection/shaders/webgpu.wgsl?raw";
import { computeCurveBaseControls } from "../compute/generators/curve-base-controls/generator.js";
import { computeCurveHeightPrecompute } from "../compute/generators/curve-height-precompute/generator.js";
import curveHeightFrag from "../compute/generators/curve-height-precompute/shaders/webgl2.frag?raw";
import curveHeightWgsl from "../compute/generators/curve-height-precompute/shaders/webgpu.wgsl?raw";
import { buildEdgeTransportAtlas } from "../compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../compute/generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../compute/generators/static-city-matrices/generator.js";
import { createWebGl2Framework } from "../compute/gpuFramework/webgl2/index.js";
import { createWebGpuFramework } from "../compute/gpuFramework/webgpu/index.js";
import type { GeneratorManifest } from "../contracts/index.js";
import { buildContourNVectors } from "../geometry/spherical.js";
import { createBabylonSceneAdapter } from "../scene/babylon/index.js";
import { createThreeSceneAdapter } from "../scene/three/index.js";
import { createZeroCopyShareHandle } from "../scene/zero-copy.js";
import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
} from "./dataset-client.js";

/**
 * Installs `window.__swDatasetSmoke`, `__swWebGpuSmoke`, and `__swWebGl2Smoke` for E2E verification.
 */
export function installDatasetSmokeHook(): void {
  (
    window as unknown as {
      __swCurveHeightShaderSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuInactive: number;
        gpuInactive: number;
        webgl2Inactive: number;
        cpuActive: number;
        gpuActive: number;
        webgl2Active: number;
      }>;
    }
  ).__swCurveHeightShaderSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 30 * degToRad, 0]),
      EARTH_RADIUS_METERS,
    );
    const speedTable = computeSpeedAlphaTable({
      firstYear: 1960,
      lastYear: 1970,
      roadModeDenseIndex: 0,
      modes: [
        { code: 1, terrestrial: true },
        { code: 2, terrestrial: false },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 1960, speedKph: 72 }] },
        { modeDenseIndex: 1, points: [{ year: 1960, speedKph: 720 }] },
      ],
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: 2,
      cityNedToEcef: matrices,
      modeTerrestrial: new Uint8Array([1, 0]),
      edges: [
        {
          originIndex: 0,
          destIndex: 1,
          modeDenseIndex: 1,
          eYearBegin: 1965,
          eYearEnd: 1970,
        },
      ],
    });
    const controls = computeCurveBaseControls({
      curveEdgeCount: atlas.curveEdgeCount,
      curveOriginIndexes: atlas.curveOriginIndexes,
      curveDestIndexes: atlas.curveDestIndexes,
      cityNedToEcef: matrices,
    });
    const cpuHeights = computeCurveHeightPrecompute({
      curveEdgeCount: atlas.curveEdgeCount,
      curveYearBegin: atlas.curveYearBegin,
      curveYearEnd: atlas.curveYearEnd,
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
      curveThetaRadians: atlas.curveThetaRadians,
      curveBaseControls: controls.curveBaseControls,
      annualGlobals: speedTable.annualGlobals,
      modeSpeedMps: speedTable.modeSpeedMps,
      modeCount: speedTable.modeCount,
      firstYear: 1960,
      lastYear: 1970,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    const yearCount = 11;
    const metaBuf = new ArrayBuffer(16);
    const metaI32 = new Int32Array(metaBuf);
    const metaU32 = new Uint32Array(metaBuf);
    const metaF32 = new Float32Array(metaBuf);
    metaI32[0] = atlas.curveYearBegin[0];
    metaI32[1] = atlas.curveYearEnd[0];
    metaU32[2] = atlas.curveModeDenseIndexes[0];
    metaF32[3] = atlas.curveThetaRadians[0];

    const paramsBuf = new ArrayBuffer(32);
    const pU32 = new Uint32Array(paramsBuf);
    const pI32 = new Int32Array(paramsBuf);
    const pF32 = new Float32Array(paramsBuf);
    pU32[0] = atlas.curveEdgeCount;
    pU32[1] = yearCount;
    pU32[2] = speedTable.modeCount;
    pI32[3] = 1960;
    pF32[4] = EARTH_RADIUS_METERS;

    let webgpuSupported = false;
    let gpuInactive = 0;
    let gpuActive = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "curveBaseControls",
            controls.curveBaseControls.byteLength,
            controls.curveBaseControls,
          );
          gpu.createStorageBuffer("curveEdgeMeta", metaBuf.byteLength, metaBuf);
          gpu.createStorageBuffer(
            "annualGlobals",
            speedTable.annualGlobals.byteLength,
            speedTable.annualGlobals,
          );
          gpu.createStorageBuffer(
            "modeSpeedMps",
            speedTable.modeSpeedMps.byteLength,
            speedTable.modeSpeedMps,
          );
          gpu.createStorageBuffer("params", paramsBuf.byteLength, paramsBuf);
          const outHandle = gpu.createStorageBuffer(
            "curveHeightByEdgeYear",
            atlas.curveEdgeCount * yearCount * 4,
          );
          const manifest: GeneratorManifest = {
            id: "curve-height-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/curve-height-precompute/index.ts",
            inputs: [],
            outputs: [],
            dependencies: [],
            bindings: [
              {
                name: "curveBaseControls",
                access: "read",
                format: "vec4<f32>",
                location: "gpu",
                bindingIndex: 0,
              },
              {
                name: "curveEdgeMeta",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 1,
              },
              {
                name: "annualGlobals",
                access: "read",
                format: "vec4<f32>",
                location: "gpu",
                bindingIndex: 2,
              },
              {
                name: "modeSpeedMps",
                access: "read",
                format: "f32",
                location: "gpu",
                bindingIndex: 3,
              },
              {
                name: "params",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 4,
              },
              {
                name: "curveHeightByEdgeYear",
                access: "write",
                format: "f32",
                location: "gpu",
                bindingIndex: 5,
              },
            ],
            scopes: ["dataset"],
            sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
            numeric: { units: "meters", precision: "f32", tolerance: 10 },
            triggers: ["dataset"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            curveHeightWgsl,
          );
          await launch(atlas.curveEdgeCount * yearCount);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU curve-height error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuInactive = f32[0];
          gpuActive = f32[5];
        } finally {
          gpu.dispose();
        }
      }
    }

    // Evaluate WebGL2 fragment shader (`webgl2.frag`)
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("WebGL2 unavailable");
    gl.getExtension("EXT_color_buffer_float");

    const ctrlTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, ctrlTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      4,
      atlas.curveEdgeCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      controls.curveBaseControls,
    );

    const metaVec4 = new Float32Array([
      atlas.curveYearBegin[0],
      atlas.curveYearEnd[0],
      atlas.curveModeDenseIndexes[0],
      atlas.curveThetaRadians[0],
    ]);
    const metaTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, metaTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      atlas.curveEdgeCount,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      metaVec4,
    );

    const agTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, agTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      yearCount,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      speedTable.annualGlobals,
    );

    const msTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, msTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32F,
      speedTable.modeCount,
      yearCount,
      0,
      gl.RED,
      gl.FLOAT,
      speedTable.modeSpeedMps,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      yearCount,
      atlas.curveEdgeCount,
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
    gl.shaderSource(fs, curveHeightFrag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(
        `curveHeight webgl2.frag error: ${gl.getShaderInfoLog(fs)}`,
      );
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ctrlTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_curveBaseControls"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, metaTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_curveEdgeMeta"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, agTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_annualGlobals"), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, msTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_modeSpeedMps"), 3);
    gl.uniform1i(gl.getUniformLocation(prog, "u_firstYear"), 1960);
    gl.uniform1f(
      gl.getUniformLocation(prog, "u_earthRadiusMeters"),
      EARTH_RADIUS_METERS,
    );

    gl.viewport(0, 0, yearCount, atlas.curveEdgeCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(yearCount * atlas.curveEdgeCount * 4);
    gl.readPixels(
      0,
      0,
      yearCount,
      atlas.curveEdgeCount,
      gl.RGBA,
      gl.FLOAT,
      rgba,
    );
    const webgl2Inactive = rgba[0];
    const webgl2Active = rgba[5 * 4];

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(ctrlTex);
    gl.deleteTexture(metaTex);
    gl.deleteTexture(agTex);
    gl.deleteTexture(msTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    return {
      webgpuSupported,
      cpuInactive: cpuHeights.curveHeightByEdgeYear[0],
      gpuInactive,
      webgl2Inactive,
      cpuActive: cpuHeights.curveHeightByEdgeYear[5],
      gpuActive,
      webgl2Active,
    };
  };
  (
    window as unknown as {
      __swCountryShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuExtrudedTopH: number;
        gpuExtrudedTopH: number;
        webgl2ExtrudedTopH: number;
        cpuProjected: [number, number, number];
        gpuProjected: [number, number, number];
        webgl2Projected: [number, number, number];
      }>;
    }
  ).__swCountryShadersSmoke = async () => {
    const countryInputVertices = new Float32Array([
      0.25, 0.5, 0.0, 1.0, 0.25, 0.5, 0.0, 0.0,
    ]);
    const extrusion = 45_000;
    const cpuExt = computeCountryExtrusion({
      vertexCount: 2,
      countryInputVertices,
      extrusion,
    });
    const cpuProj = projectCountryVertices({
      vertexCount: 2,
      countryExtrudedLonLat: cpuExt.countryExtrudedLonLat,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });

    let webgpuSupported = false;
    let gpuExtrudedTopH = 0;
    let gpuProjected: [number, number, number] = [0, 0, 0];

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        const device = await adapter.requestDevice();
        webgpuSupported = true;

        const inBuf = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(inBuf, 0, countryInputVertices);

        const extBuf = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage:
            GPUBufferUsage.STORAGE |
            GPUBufferUsage.COPY_SRC |
            GPUBufferUsage.COPY_DST,
        });
        const extParams = new ArrayBuffer(16);
        new Uint32Array(extParams, 0, 1)[0] = 2;
        new Float32Array(extParams, 4, 1)[0] = extrusion;
        const extParamsBuf = device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(extParamsBuf, 0, extParams);

        const extMod = device.createShaderModule({
          code: countryExtrusionWgsl,
        });
        const extPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: extMod, entryPoint: "main" },
        });
        const extBg = device.createBindGroup({
          layout: extPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: inBuf } },
            { binding: 1, resource: { buffer: extBuf } },
            { binding: 2, resource: { buffer: extParamsBuf } },
          ],
        });

        const outBuf = device.createBuffer({
          size: 2 * 3 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const projParams = new ArrayBuffer(32);
        new Uint32Array(projParams, 0, 3).set([2, 0, 1]);
        new Float32Array(projParams, 12, 2).set([0.5, EARTH_RADIUS_METERS]);
        const projParamsBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(projParamsBuf, 0, projParams);

        const projMod = device.createShaderModule({
          code: countryProjectionWgsl,
        });
        const projPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: projMod, entryPoint: "main" },
        });
        const projBg = device.createBindGroup({
          layout: projPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: extBuf } },
            { binding: 1, resource: { buffer: outBuf } },
            { binding: 2, resource: { buffer: projParamsBuf } },
          ],
        });

        const extRead = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const outRead = device.createBuffer({
          size: 2 * 3 * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });

        const enc = device.createCommandEncoder();
        const p1 = enc.beginComputePass();
        p1.setPipeline(extPipe);
        p1.setBindGroup(0, extBg);
        p1.dispatchWorkgroups(1);
        p1.end();

        const p2 = enc.beginComputePass();
        p2.setPipeline(projPipe);
        p2.setBindGroup(0, projBg);
        p2.dispatchWorkgroups(1);
        p2.end();

        enc.copyBufferToBuffer(extBuf, 0, extRead, 0, extBuf.size);
        enc.copyBufferToBuffer(outBuf, 0, outRead, 0, outBuf.size);
        device.queue.submit([enc.finish()]);

        await extRead.mapAsync(GPUMapMode.READ);
        const extOut = new Float32Array(extRead.getMappedRange().slice(0));
        extRead.unmap();
        gpuExtrudedTopH = extOut[2];

        await outRead.mapAsync(GPUMapMode.READ);
        const projOut = new Float32Array(outRead.getMappedRange().slice(0));
        outRead.unmap();
        gpuProjected = [projOut[0], projOut[1], projOut[2]];

        inBuf.destroy();
        extBuf.destroy();
        extParamsBuf.destroy();
        outBuf.destroy();
        projParamsBuf.destroy();
        extRead.destroy();
        outRead.destroy();
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 1;
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("WebGL2 context unavailable");
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("EXT_color_buffer_float unavailable");
    }

    const makeTex = (data: Float32Array | null) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        2,
        1,
        0,
        gl.RGBA,
        gl.FLOAT,
        data,
      );
      return tex;
    };

    const vsSrc = `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`;
    const compileProg = (fragSrc: string) => {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) throw new Error("WebGL2 alloc failed");
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      gl.shaderSource(fs, fragSrc);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        throw new Error(`WebGL2 frag error: ${gl.getShaderInfoLog(fs)}`);
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      return { prog, vs, fs };
    };

    const inTex = makeTex(countryInputVertices);
    const extTex = makeTex(null);
    const outTex = makeTex(null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const extProg = compileProg(countryExtrusionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      extTex,
      0,
    );
    gl.useProgram(extProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, inTex);
    gl.uniform1i(
      gl.getUniformLocation(extProg.prog, "u_countryInputVertices"),
      0,
    );
    gl.uniform1f(gl.getUniformLocation(extProg.prog, "u_extrusion"), extrusion);
    gl.viewport(0, 0, 2, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const extRgba = new Float32Array(2 * 4);
    gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.FLOAT, extRgba);
    const webgl2ExtrudedTopH = extRgba[2];

    const projProg = compileProg(countryProjectionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outTex,
      0,
    );
    gl.useProgram(projProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, extTex);
    gl.uniform1i(
      gl.getUniformLocation(projProg.prog, "u_countryExtrudedLonLat"),
      0,
    );
    gl.uniform1i(gl.getUniformLocation(projProg.prog, "u_startMode"), 0);
    gl.uniform1i(gl.getUniformLocation(projProg.prog, "u_endMode"), 1);
    gl.uniform1f(gl.getUniformLocation(projProg.prog, "u_blendT"), 0.5);
    gl.uniform1f(
      gl.getUniformLocation(projProg.prog, "u_earthRadius"),
      EARTH_RADIUS_METERS,
    );
    gl.viewport(0, 0, 2, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const projRgba = new Float32Array(2 * 4);
    gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.FLOAT, projRgba);
    const webgl2Projected: [number, number, number] = [
      projRgba[0],
      projRgba[1],
      projRgba[2],
    ];

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(inTex);
    gl.deleteTexture(extTex);
    gl.deleteTexture(outTex);
    gl.deleteProgram(extProg.prog);
    gl.deleteShader(extProg.vs);
    gl.deleteShader(extProg.fs);
    gl.deleteProgram(projProg.prog);
    gl.deleteShader(projProg.vs);
    gl.deleteShader(projProg.fs);

    return {
      webgpuSupported,
      cpuExtrudedTopH: cpuExt.countryExtrudedLonLat[2],
      gpuExtrudedTopH,
      webgl2ExtrudedTopH,
      cpuProjected: [
        cpuProj.countryVertices[0],
        cpuProj.countryVertices[1],
        cpuProj.countryVertices[2],
      ],
      gpuProjected,
      webgl2Projected,
    };
  };
  (
    window as unknown as {
      __swZeroCopySmoke: () => Promise<{
        threeWebgl2Mode: string;
        babylonWebgl2Mode: string;
        threeCrossApiFallbackMode: string;
        webgpuSupported: boolean;
        babylonWebgpuMode: string;
      }>;
    }
  ).__swZeroCopySmoke = async () => {
    // 1. Three.js WebGLRenderer sharing WebGL2RenderingContext
    const threeCanvas = document.createElement("canvas");
    const threeGl = threeCanvas.getContext("webgl2");
    if (!threeGl) throw new Error("WebGL2 context unavailable for Three");
    const threeRenderer = new WebGLRenderer({
      canvas: threeCanvas,
      context: threeGl,
    });
    const threeHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgl2",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedGl: threeGl,
      rendererGl: threeRenderer.getContext() as WebGL2RenderingContext,
    });
    threeRenderer.dispose();

    // 2. Babylon.js ThinEngine sharing WebGL2RenderingContext
    const babylonCanvas = document.createElement("canvas");
    const babylonGl = babylonCanvas.getContext("webgl2");
    if (!babylonGl) throw new Error("WebGL2 context unavailable for Babylon");
    const babylonEngine = new ThinEngine(babylonGl, false);
    const babylonHandle = createZeroCopyShareHandle({
      renderer: "babylon",
      profile: "webgl2",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedGl: babylonGl,
      rendererGl: (babylonEngine as unknown as { _gl: WebGL2RenderingContext })
        ._gl,
    });
    babylonEngine.dispose();

    // 3. Cross-API fallback (Three WebGLRenderer + WebGPU compute)
    const threeCrossApiHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgpu",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedDevice: {},
      webgpuRendererAvailable: false,
    });

    // 4. Babylon + WebGPU device sharing probe
    let webgpuSupported = false;
    let babylonWebgpuMode = "fallback";
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        const device = await adapter.requestDevice();
        webgpuSupported = true;
        const wgHandle = createZeroCopyShareHandle({
          renderer: "babylon",
          profile: "webgpu",
          resourceId: "coneVertices",
          byteLength: 256,
          sharedDevice: device,
          rendererDevice: device,
        });
        babylonWebgpuMode = wgHandle.mode;
      }
    }

    return {
      threeWebgl2Mode: threeHandle.mode,
      babylonWebgl2Mode: babylonHandle.mode,
      threeCrossApiFallbackMode: threeCrossApiHandle.mode,
      webgpuSupported,
      babylonWebgpuMode,
    };
  };
  (
    window as unknown as {
      __swSceneAdaptersSmoke: () => Promise<{
        threeGroups: string[];
        threeCountryKind?: string;
        babylonGroups: string[];
        babylonCountryKind?: string;
      }>;
    }
  ).__swSceneAdaptersSmoke = async () => {
    const payload = {
      countries: {
        vertices: new Float32Array([10, 20, 30, 40, 50, 60, 70, 80, 90]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      cones: {
        vertices: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      curves: {
        vertices: new Float32Array([0, 0, 0, 100, 200, 300]),
        indices: new Uint32Array([0, 1]),
      },
    };

    const threeScene = new ThreeScene();
    const threeAdapter = createThreeSceneAdapter(threeScene);
    threeAdapter.resetScene();
    const threeSummary = threeAdapter.applyPublishedOutputs(payload);
    const threeCountryKind =
      threeAdapter.getPickingMetadata("sw-countries")?.kind;
    threeAdapter.dispose();

    const engine = new NullEngine();
    const babylonScene = new BabylonScene(engine);
    const babylonAdapter = createBabylonSceneAdapter(babylonScene);
    babylonAdapter.resetScene();
    const babylonSummary = babylonAdapter.applyPublishedOutputs(payload);
    const babylonCountryKind =
      babylonAdapter.getPickingMetadata("sw-countries")?.kind;
    babylonAdapter.dispose();
    babylonScene.dispose();
    engine.dispose();

    return {
      threeGroups: [...threeSummary.appliedGroups],
      threeCountryKind,
      babylonGroups: [...babylonSummary.appliedGroups],
      babylonCountryKind,
    };
  };
  (
    window as unknown as {
      __swQueryWorkerSmoke: () => Promise<{
        searchCityCodes: number[];
        inspectedCityName?: string;
      }>;
    }
  ).__swQueryWorkerSmoke = async () => {
    const worker = new Worker(new URL("./query.worker.ts", import.meta.url), {
      type: "module",
    });
    const rpc = <T>(msg: unknown) =>
      new Promise<T>((resolve) => {
        const onMsg = (ev: MessageEvent<T>) => {
          worker.removeEventListener("message", onMsg);
          resolve(ev.data);
        };
        worker.addEventListener("message", onMsg);
        worker.postMessage(msg);
      });

    await rpc({
      type: "index",
      payload: {
        cityCodes: new Int32Array([10, 20]),
        cityNames: ["Paris", "Berlin"],
        countryCodes: ["FR", "DE"],
        edgeCount: 1,
        edgeSrcIndexes: new Uint32Array([0]),
        edgeDstIndexes: new Uint32Array([1]),
        edgeYearBegin: new Int32Array([1960]),
        edgeYearEnd: new Int32Array([2020]),
        enrichmentIndex: { tables: [] },
      },
    });

    const qRes = await rpc<{
      type: "queryResult";
      results: Array<{ cityCode: number }>;
    }>({
      type: "query",
      requestId: 1,
      filter: { text: "par", countryCode: "FR", year: 2000 },
    });

    const iRes = await rpc<{
      type: "inspectResult";
      view: { cityName: string } | null;
    }>({
      type: "inspect",
      requestId: 2,
      cityCode: 10,
      year: 2000,
    });

    worker.terminate();
    return {
      searchCityCodes: qRes.results.map((r) => r.cityCode),
      inspectedCityName: iRes.view?.cityName,
    };
  };
  (
    window as unknown as {
      __swParity20Smoke: () => Promise<{
        cityCount: number;
        sampledYearsCount: number;
        webgpuSupported: boolean;
        webgpuConeMismatches: number;
        webgpuConeMaxErr: number;
        webgpuCurveMaxErr: number;
        webgpuCountryMaxErr: number;
        webgl2ConeMismatches: number;
        webgl2ConeMaxErr: number;
        webgl2CurveMaxErr: number;
        webgl2CountryMaxErr: number;
        totalGpuMs: number;
        totalWebgl2Ms: number;
      }>;
    }
  ).__swParity20Smoke = async () => {
    const ds = buildParity20Dataset(42);
    const C = ds.cityCount;
    const N = 72;
    const kMax = 8;

    const cityNedToEcef = buildStaticCityMatrices(
      ds.cityLonLatRadians,
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(cityNedToEcef);
    const knnBase = computeConeLengthAndKnnBase(cityNedToEcef, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    const speedTable = computeSpeedAlphaTable({
      firstYear: ds.firstYear,
      lastYear: ds.lastYear,
      roadModeDenseIndex: 0,
      modes: ds.modes,
      speedSeries: ds.speedSeries,
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: C,
      cityNedToEcef,
      modeTerrestrial: ds.modeTerrestrial,
      edges: ds.edges,
    });
    const knnK = new Int32Array(C * kMax);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < kMax; k += 1) {
        knnK[c * kMax + k] =
          knnBase.neighborIndexes[c * knnBase.neighborLimit + k];
      }
    }

    const baseControls = computeCurveBaseControls({
      curveEdgeCount: atlas.curveEdgeCount,
      curveOriginIndexes: atlas.curveOriginIndexes,
      curveDestIndexes: atlas.curveDestIndexes,
      cityNedToEcef,
    });
    const cpuHeights = computeCurveHeightPrecompute({
      curveEdgeCount: atlas.curveEdgeCount,
      curveYearBegin: atlas.curveYearBegin,
      curveYearEnd: atlas.curveYearEnd,
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
      curveThetaRadians: atlas.curveThetaRadians,
      curveBaseControls: baseControls.curveBaseControls,
      annualGlobals: speedTable.annualGlobals,
      modeSpeedMps: speedTable.modeSpeedMps,
      modeCount: speedTable.modeCount,
      firstYear: ds.firstYear,
      lastYear: ds.lastYear,
    });

    const cpuCountryExt = computeCountryExtrusion({
      vertexCount: C,
      countryInputVertices: ds.countryInputVertices,
      extrusion: 25_000,
    });
    const cpuCountryProj = projectCountryVertices({
      vertexCount: C,
      countryExtrudedLonLat: cpuCountryExt.countryExtrudedLonLat,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });

    let webgpuSupported = false;
    let webgpuConeMismatches = 0;
    let webgpuConeMaxErr = 0;
    let webgpuCurveMaxErr = 0;
    let webgpuCountryMaxErr = 0;
    let totalGpuMs = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        const device = await adapter.requestDevice();
        webgpuSupported = true;
        const tGpu0 = performance.now();

        // 1. Curve height precompute across all edges & years
        const edgeMeta = new Int32Array(atlas.curveEdgeCount * 4);
        const edgeMetaF = new Float32Array(edgeMeta.buffer);
        for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
          edgeMeta[e * 4 + 0] = atlas.curveYearBegin[e];
          edgeMeta[e * 4 + 1] = atlas.curveYearEnd[e];
          edgeMeta[e * 4 + 2] = atlas.curveModeDenseIndexes[e];
          edgeMetaF[e * 4 + 3] = atlas.curveThetaRadians[e];
        }
        const ctrlBuf = device.createBuffer({
          size: baseControls.curveBaseControls.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(ctrlBuf, 0, baseControls.curveBaseControls);
        const metaBuf = device.createBuffer({
          size: edgeMeta.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(metaBuf, 0, edgeMeta);
        const agBuf = device.createBuffer({
          size: speedTable.annualGlobals.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(agBuf, 0, speedTable.annualGlobals);
        const msBuf = device.createBuffer({
          size: speedTable.modeSpeedMps.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(msBuf, 0, speedTable.modeSpeedMps);
        const hOutBuf = device.createBuffer({
          size: cpuHeights.curveHeightByEdgeYear.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const hReadBuf = device.createBuffer({
          size: cpuHeights.curveHeightByEdgeYear.byteLength,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const hParams = new ArrayBuffer(32);
        new Uint32Array(hParams, 0, 4).set([
          atlas.curveEdgeCount,
          ds.yearCount,
          speedTable.modeCount,
          0,
        ]);
        new Int32Array(hParams, 12, 1)[0] = ds.firstYear;
        new Float32Array(hParams, 16, 1)[0] = EARTH_RADIUS_METERS;
        const hParamsBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(hParamsBuf, 0, hParams);

        const hMod = device.createShaderModule({ code: curveHeightWgsl });
        const hPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: hMod, entryPoint: "main" },
        });
        const hBg = device.createBindGroup({
          layout: hPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: ctrlBuf } },
            { binding: 1, resource: { buffer: metaBuf } },
            { binding: 2, resource: { buffer: agBuf } },
            { binding: 3, resource: { buffer: msBuf } },
            { binding: 4, resource: { buffer: hParamsBuf } },
            { binding: 5, resource: { buffer: hOutBuf } },
          ],
        });
        const hEnc = device.createCommandEncoder();
        const hPass = hEnc.beginComputePass();
        hPass.setPipeline(hPipe);
        hPass.setBindGroup(0, hBg);
        hPass.dispatchWorkgroups(
          Math.ceil((atlas.curveEdgeCount * ds.yearCount) / 64),
        );
        hPass.end();
        hEnc.copyBufferToBuffer(hOutBuf, 0, hReadBuf, 0, hOutBuf.size);
        device.queue.submit([hEnc.finish()]);
        await hReadBuf.mapAsync(GPUMapMode.READ);
        const gpuHeights = new Float32Array(hReadBuf.getMappedRange().slice(0));
        hReadBuf.unmap();

        for (const y of ds.sampledYears) {
          const yi = y - ds.firstYear;
          for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
            const idx = e * ds.yearCount + yi;
            const diff = Math.abs(
              gpuHeights[idx] - cpuHeights.curveHeightByEdgeYear[idx],
            );
            if (diff > webgpuCurveMaxErr) webgpuCurveMaxErr = diff;
          }
        }
        ctrlBuf.destroy();
        metaBuf.destroy();
        agBuf.destroy();
        msBuf.destroy();
        hOutBuf.destroy();
        hReadBuf.destroy();
        hParamsBuf.destroy();

        // 2. Country extrusion + projection
        const cInBuf = device.createBuffer({
          size: ds.countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cInBuf, 0, ds.countryInputVertices);
        const cExtBuf = device.createBuffer({
          size: ds.countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const cExtP = new ArrayBuffer(16);
        new Uint32Array(cExtP, 0, 1)[0] = C;
        new Float32Array(cExtP, 4, 1)[0] = 25_000;
        const cExtPBuf = device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cExtPBuf, 0, cExtP);

        const cOutBuf = device.createBuffer({
          size: C * 3 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const cOutRead = device.createBuffer({
          size: C * 3 * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const cProjP = new ArrayBuffer(32);
        new Uint32Array(cProjP, 0, 3).set([C, 0, 1]);
        new Float32Array(cProjP, 12, 2).set([0.5, EARTH_RADIUS_METERS]);
        const cProjPBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cProjPBuf, 0, cProjP);

        const cExtPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: countryExtrusionWgsl }),
            entryPoint: "main",
          },
        });
        const cProjPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: countryProjectionWgsl }),
            entryPoint: "main",
          },
        });
        const cEnc = device.createCommandEncoder();
        const cp1 = cEnc.beginComputePass();
        cp1.setPipeline(cExtPipe);
        cp1.setBindGroup(
          0,
          device.createBindGroup({
            layout: cExtPipe.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: cInBuf } },
              { binding: 1, resource: { buffer: cExtBuf } },
              { binding: 2, resource: { buffer: cExtPBuf } },
            ],
          }),
        );
        cp1.dispatchWorkgroups(Math.ceil(C / 64));
        cp1.end();
        const cp2 = cEnc.beginComputePass();
        cp2.setPipeline(cProjPipe);
        cp2.setBindGroup(
          0,
          device.createBindGroup({
            layout: cProjPipe.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: cExtBuf } },
              { binding: 1, resource: { buffer: cOutBuf } },
              { binding: 2, resource: { buffer: cProjPBuf } },
            ],
          }),
        );
        cp2.dispatchWorkgroups(Math.ceil(C / 64));
        cp2.end();
        cEnc.copyBufferToBuffer(cOutBuf, 0, cOutRead, 0, cOutBuf.size);
        device.queue.submit([cEnc.finish()]);
        await cOutRead.mapAsync(GPUMapMode.READ);
        const gpuCountryOut = new Float32Array(
          cOutRead.getMappedRange().slice(0),
        );
        cOutRead.unmap();
        for (let i = 0; i < C * 3; i += 1) {
          const diff = Math.abs(
            gpuCountryOut[i] - cpuCountryProj.countryVertices[i],
          );
          if (diff > webgpuCountryMaxErr) webgpuCountryMaxErr = diff;
        }
        cInBuf.destroy();
        cExtBuf.destroy();
        cExtPBuf.destroy();
        cOutBuf.destroy();
        cOutRead.destroy();
        cProjPBuf.destroy();

        // 3. Cone O7 across all 10 sampled years
        const matBuf = device.createBuffer({
          size: matrices32.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(matBuf, 0, matrices32);
        const knnBuf = device.createBuffer({
          size: knnK.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(knnBuf, 0, knnK);
        const rimBuf = device.createBuffer({
          size: C * N * 4 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const tOutBuf = device.createBuffer({
          size: C * N * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const tReadBuf = device.createBuffer({
          size: C * N * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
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

        for (const y of ds.sampledYears) {
          const raw = computeRawCones({
            cityCount: C,
            cityNedToEcef,
            annualGlobals: speedTable.annualGlobals,
            modeAlpha: speedTable.modeAlpha,
            modeCount: speedTable.modeCount,
            yearIndex: y - ds.firstYear,
            year: y,
            edgeRangesByCity: atlas.edgeRangesByCity,
            terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
            terrestrialYearBegin: atlas.terrestrialYearBegin,
            terrestrialYearEnd: atlas.terrestrialYearEnd,
            terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
            coneLengthMeters: knnBase.coneLengthMeters,
            attenuationRadians: Math.PI / 9,
            azimuthSampleCount: N,
          });
          const cpuExh = computeConeIntersectionsExhaustive({
            cityCount: C,
            cityNedToEcef: matrices32,
            rawConeRimEcef: raw.rawConeRimEcef,
            knnSelectedBySector: knnK,
            neighborLimit: kMax,
            kSelectedNeighbor: kMax,
            azimuthSampleCount: N,
          });
          device.queue.writeBuffer(rimBuf, 0, raw.rawConeRimEcef);
          const enc = device.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(o7Pipe);
          pass.setBindGroup(0, o7Bg);
          pass.dispatchWorkgroups(Math.ceil((C * N) / 64));
          pass.end();
          enc.copyBufferToBuffer(tOutBuf, 0, tReadBuf, 0, tOutBuf.size);
          device.queue.submit([enc.finish()]);
          await tReadBuf.mapAsync(GPUMapMode.READ);
          const gpuT = new Float32Array(tReadBuf.getMappedRange().slice(0));
          tReadBuf.unmap();
          const cmp = compareConeIntersections(
            cpuExh.tConesMeters,
            gpuT,
            100.0,
          );
          webgpuConeMismatches += cmp.mismatches;
          if (cmp.maxErrorMeters > webgpuConeMaxErr) {
            webgpuConeMaxErr = cmp.maxErrorMeters;
          }
        }
        matBuf.destroy();
        knnBuf.destroy();
        rimBuf.destroy();
        tOutBuf.destroy();
        tReadBuf.destroy();
        totalGpuMs = performance.now() - tGpu0;
      }
    }

    // WebGL2 10-year parity check
    const tGl0 = performance.now();
    let webgl2ConeMismatches = 0;
    let webgl2ConeMaxErr = 0;
    let webgl2CurveMaxErr = 0;
    let webgl2CountryMaxErr = 0;

    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("WebGL2 unavailable");
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("EXT_color_buffer_float unavailable");
    }

    const vsSrc = `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`;
    const compileProg = (fragSrc: string) => {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) throw new Error("WebGL2 alloc failed");
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      gl.shaderSource(fs, fragSrc);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        throw new Error(`WebGL2 frag error: ${gl.getShaderInfoLog(fs)}`);
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      return { prog, vs, fs };
    };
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

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    // WebGL2 curve height precompute
    const edgeMetaF = new Float32Array(atlas.curveEdgeCount * 4);
    for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
      edgeMetaF[e * 4 + 0] = atlas.curveYearBegin[e];
      edgeMetaF[e * 4 + 1] = atlas.curveYearEnd[e];
      edgeMetaF[e * 4 + 2] = atlas.curveModeDenseIndexes[e];
      edgeMetaF[e * 4 + 3] = atlas.curveThetaRadians[e];
    }
    const glCtrlTex = makeTex(
      gl.RGBA32F,
      4,
      atlas.curveEdgeCount,
      gl.RGBA,
      gl.FLOAT,
      baseControls.curveBaseControls,
    );
    const glMetaTex = makeTex(
      gl.RGBA32F,
      1,
      atlas.curveEdgeCount,
      gl.RGBA,
      gl.FLOAT,
      edgeMetaF,
    );
    const glAgTex = makeTex(
      gl.RGBA32F,
      1,
      ds.yearCount,
      gl.RGBA,
      gl.FLOAT,
      speedTable.annualGlobals,
    );
    const glMsTex = makeTex(
      gl.R32F,
      speedTable.modeCount,
      ds.yearCount,
      gl.RED,
      gl.FLOAT,
      speedTable.modeSpeedMps,
    );
    const glHOut = makeTex(
      gl.RGBA32F,
      ds.yearCount,
      atlas.curveEdgeCount,
      gl.RGBA,
      gl.FLOAT,
      null,
    );
    const glHProg = compileProg(curveHeightFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      glHOut,
      0,
    );
    gl.useProgram(glHProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glCtrlTex);
    gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_curveBaseControls"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glMetaTex);
    gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_curveEdgeMeta"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glAgTex);
    gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_annualGlobals"), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, glMsTex);
    gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_modeSpeedMps"), 3);
    gl.uniform1i(
      gl.getUniformLocation(glHProg.prog, "u_firstYear"),
      ds.firstYear,
    );
    gl.uniform1f(
      gl.getUniformLocation(glHProg.prog, "u_earthRadiusMeters"),
      EARTH_RADIUS_METERS,
    );
    gl.viewport(0, 0, ds.yearCount, atlas.curveEdgeCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const glHRgba = new Float32Array(ds.yearCount * atlas.curveEdgeCount * 4);
    gl.readPixels(
      0,
      0,
      ds.yearCount,
      atlas.curveEdgeCount,
      gl.RGBA,
      gl.FLOAT,
      glHRgba,
    );
    for (const y of ds.sampledYears) {
      const yi = y - ds.firstYear;
      for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
        const idx = e * ds.yearCount + yi;
        const diff = Math.abs(
          glHRgba[idx * 4] - cpuHeights.curveHeightByEdgeYear[idx],
        );
        if (diff > webgl2CurveMaxErr) webgl2CurveMaxErr = diff;
      }
    }
    gl.deleteTexture(glCtrlTex);
    gl.deleteTexture(glMetaTex);
    gl.deleteTexture(glAgTex);
    gl.deleteTexture(glMsTex);
    gl.deleteTexture(glHOut);
    gl.deleteProgram(glHProg.prog);
    gl.deleteShader(glHProg.vs);
    gl.deleteShader(glHProg.fs);

    // WebGL2 country extrusion + projection
    const cInTex = makeTex(
      gl.RGBA32F,
      C,
      1,
      gl.RGBA,
      gl.FLOAT,
      ds.countryInputVertices,
    );
    const cExtTex = makeTex(gl.RGBA32F, C, 1, gl.RGBA, gl.FLOAT, null);
    const cOutTex = makeTex(gl.RGBA32F, C, 1, gl.RGBA, gl.FLOAT, null);
    const glCExt = compileProg(countryExtrusionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      cExtTex,
      0,
    );
    gl.useProgram(glCExt.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cInTex);
    gl.uniform1i(
      gl.getUniformLocation(glCExt.prog, "u_countryInputVertices"),
      0,
    );
    gl.uniform1f(gl.getUniformLocation(glCExt.prog, "u_extrusion"), 25_000);
    gl.viewport(0, 0, C, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const glCProj = compileProg(countryProjectionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      cOutTex,
      0,
    );
    gl.useProgram(glCProj.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cExtTex);
    gl.uniform1i(
      gl.getUniformLocation(glCProj.prog, "u_countryExtrudedLonLat"),
      0,
    );
    gl.uniform1i(gl.getUniformLocation(glCProj.prog, "u_startMode"), 0);
    gl.uniform1i(gl.getUniformLocation(glCProj.prog, "u_endMode"), 1);
    gl.uniform1f(gl.getUniformLocation(glCProj.prog, "u_blendT"), 0.5);
    gl.uniform1f(
      gl.getUniformLocation(glCProj.prog, "u_earthRadius"),
      EARTH_RADIUS_METERS,
    );
    gl.viewport(0, 0, C, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const glCOut = new Float32Array(C * 4);
    gl.readPixels(0, 0, C, 1, gl.RGBA, gl.FLOAT, glCOut);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < 3; k += 1) {
        const diff = Math.abs(
          glCOut[c * 4 + k] - cpuCountryProj.countryVertices[c * 3 + k],
        );
        if (diff > webgl2CountryMaxErr) webgl2CountryMaxErr = diff;
      }
    }
    gl.deleteTexture(cInTex);
    gl.deleteTexture(cExtTex);
    gl.deleteTexture(cOutTex);
    gl.deleteProgram(glCExt.prog);
    gl.deleteShader(glCExt.vs);
    gl.deleteShader(glCExt.fs);
    gl.deleteProgram(glCProj.prog);
    gl.deleteShader(glCProj.vs);
    gl.deleteShader(glCProj.fs);

    // WebGL2 Cone O7 across 10 sampled years
    const matTex = makeTex(gl.RGBA32F, 4, C, gl.RGBA, gl.FLOAT, matrices32);
    const knnTex = makeTex(gl.R32I, kMax, C, gl.RED_INTEGER, gl.INT, knnK);
    const rimTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
    const o7OutTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
    const glO7 = compileProg(coneO7Frag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      o7OutTex,
      0,
    );
    gl.useProgram(glO7.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_cityMatrices"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, rimTex);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_rawConeRimEcef"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, knnTex);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_knnSelectedBySector"), 2);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_cityCount"), C);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_azimuthCount"), N);
    gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_neighborLimit"), kMax);

    const glTRgba = new Float32Array(C * N * 4);
    const glTOut = new Float32Array(C * N);
    for (const y of ds.sampledYears) {
      const raw = computeRawCones({
        cityCount: C,
        cityNedToEcef,
        annualGlobals: speedTable.annualGlobals,
        modeAlpha: speedTable.modeAlpha,
        modeCount: speedTable.modeCount,
        yearIndex: y - ds.firstYear,
        year: y,
        edgeRangesByCity: atlas.edgeRangesByCity,
        terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
        terrestrialYearBegin: atlas.terrestrialYearBegin,
        terrestrialYearEnd: atlas.terrestrialYearEnd,
        terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
        coneLengthMeters: knnBase.coneLengthMeters,
        attenuationRadians: Math.PI / 9,
        azimuthSampleCount: N,
      });
      const cpuExh = computeConeIntersectionsExhaustive({
        cityCount: C,
        cityNedToEcef: matrices32,
        rawConeRimEcef: raw.rawConeRimEcef,
        knnSelectedBySector: knnK,
        neighborLimit: kMax,
        kSelectedNeighbor: kMax,
        azimuthSampleCount: N,
      });
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, rimTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        N,
        C,
        gl.RGBA,
        gl.FLOAT,
        raw.rawConeRimEcef,
      );
      gl.viewport(0, 0, N, C);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, glTRgba);
      for (let i = 0; i < C * N; i += 1) {
        glTOut[i] = glTRgba[i * 4];
      }
      const cmp = compareConeIntersections(cpuExh.tConesMeters, glTOut, 100.0);
      webgl2ConeMismatches += cmp.mismatches;
      if (cmp.maxErrorMeters > webgl2ConeMaxErr) {
        webgl2ConeMaxErr = cmp.maxErrorMeters;
      }
    }

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(matTex);
    gl.deleteTexture(knnTex);
    gl.deleteTexture(rimTex);
    gl.deleteTexture(o7OutTex);
    gl.deleteProgram(glO7.prog);
    gl.deleteShader(glO7.vs);
    gl.deleteShader(glO7.fs);

    const totalWebgl2Ms = performance.now() - tGl0;

    return {
      cityCount: C,
      sampledYearsCount: ds.sampledYears.length,
      webgpuSupported,
      webgpuConeMismatches,
      webgpuConeMaxErr,
      webgpuCurveMaxErr,
      webgpuCountryMaxErr,
      webgl2ConeMismatches,
      webgl2ConeMaxErr,
      webgl2CurveMaxErr,
      webgl2CountryMaxErr,
      totalGpuMs,
      totalWebgl2Ms,
    };
  };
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
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        const device = await adapter.requestDevice();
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
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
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

    return {
      cityCount: C,
      edgeCount: ds.edges.length,
      sampledYearsCount: ds.sampledYears.length,
      webgpu: webgpuSummary,
      webgl2: webgl2Summary,
    };
  };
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

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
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
    }

    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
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
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swTpaysShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuNorth: number;
        gpuNorth: number;
        cpuEast: number;
        gpuEast: number;
        gpuMissing: number;
        webgl2North: number;
        webgl2East: number;
      }>;
    }
  ).__swTpaysShadersSmoke = async () => {
    const degToRad = Math.PI / 180;
    const contour = buildContourNVectors(
      {
        type: "Polygon",
        coordinates: [
          [
            [-2, -2],
            [2, -2],
            [2, 2],
            [-2, 2],
            [-2, -2],
          ],
        ],
      },
      { maxSegmentRad: 0.05 },
    );
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 10 * degToRad, 10 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const cityContourIndex = new Int32Array([0, -1]);
    const cpuOracle = computeBorderRaycastTpays({
      cityCount: 2,
      cityNedToEcef: matrices64,
      cityContourIndex,
      contourPoints: contour.contourPoints,
      contourMeta: contour.contourMeta,
    });

    const totalPts = contour.pointCount;
    const ptsVec4 = new Float32Array(contour.contourPoints);
    const metaU32 = new Uint32Array(contour.contourMeta.length * 2);
    for (let i = 0; i < contour.contourMeta.length; i += 1) {
      metaU32[i * 2 + 0] = contour.contourMeta[i].offset;
      metaU32[i * 2 + 1] = contour.contourMeta[i].size;
    }

    let webgpuSupported = false;
    let gpuNorth = 0;
    let gpuEast = 0;
    let gpuMissing = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "cityContourIndex",
            cityContourIndex.byteLength,
            cityContourIndex,
          );
          gpu.createStorageBuffer("contourPoints", ptsVec4.byteLength, ptsVec4);
          gpu.createStorageBuffer("contourMeta", metaU32.byteLength, metaU32);
          const outHandle = gpu.createStorageBuffer(
            "tPaysRadians",
            2 * 360 * 4,
          );

          const manifest: GeneratorManifest = {
            id: "tpays-wgsl-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule: "src/compute/generators/border-raycast-tpays/index.ts",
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
                name: "cityContourIndex",
                access: "read",
                format: "i32",
                location: "gpu",
                bindingIndex: 1,
              },
              {
                name: "contourPoints",
                access: "read",
                format: "vec4<f32>",
                location: "gpu",
                bindingIndex: 2,
              },
              {
                name: "contourMeta",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 3,
              },
              {
                name: "tPaysRadians",
                access: "write",
                format: "f32",
                location: "gpu",
                bindingIndex: 4,
              },
            ],
            scopes: ["dataset"],
            sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
            numeric: { units: "radians", precision: "f32", tolerance: 1e-5 },
            triggers: ["dataset"],
            validation: [],
          };

          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            tpaysWebGpuWgsl,
          );
          await launch(2 * 360);
          const err = await device.popErrorScope();
          if (err) {
            throw new Error(`WebGPU validation error: ${err.message}`);
          }
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("tPays WebGPU readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuNorth = f32[0];
          gpuEast = f32[90];
          gpuMissing = f32[360];
        } finally {
          gpu.dispose();
        }
      }
    }

    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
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
      2,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const idxTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, idxTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32I,
      2,
      1,
      0,
      gl.RED_INTEGER,
      gl.INT,
      cityContourIndex,
    );

    const ptsTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, ptsTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      totalPts,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      ptsVec4,
    );

    const metaI32 = new Int32Array(metaU32);
    const metaTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, metaTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG32I,
      contour.contourMeta.length,
      1,
      0,
      gl.RG_INTEGER,
      gl.INT,
      metaI32,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      360,
      2,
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

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog)
      throw new Error("Failed to allocate WebGL2 program");
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, tpaysWebGl2Frag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`tpays webgl2.frag error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, idxTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityContourIndex"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, ptsTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_contourPoints"), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, metaTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_contourMeta"), 3);

    gl.viewport(0, 0, 360, 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(360 * 2 * 4);
    gl.readPixels(0, 0, 360, 2, gl.RGBA, gl.FLOAT, rgba);
    const webgl2North = rgba[0];
    const webgl2East = rgba[90 * 4];

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteTexture(idxTex);
    gl.deleteTexture(ptsTex);
    gl.deleteTexture(metaTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    return {
      webgpuSupported,
      cpuNorth: cpuOracle.tPaysRadians[0],
      gpuNorth,
      cpuEast: cpuOracle.tPaysRadians[90],
      gpuEast,
      gpuMissing,
      webgl2North,
      webgl2East,
    };
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swKnnBaseShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuNeighbors: number[];
        gpuNeighbors: number[];
        cpuConeLengthMeters: number;
        gpuConeLengthMeters: number;
        webgl2PairTheta: number;
        cpuPairTheta: number;
        webgl2PairSector: number;
      }>;
    }
  ).__swKnnBaseShadersSmoke = async () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad,
      0 * degToRad,
      1 * degToRad,
      0 * degToRad,
      2 * degToRad,
      1.5 * degToRad,
      0 * degToRad,
    ]);
    const matrices64 = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const matrices32 = new Float32Array(matrices64);
    const cpuOracle = computeConeLengthAndKnnBase(matrices64, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });
    const cityCount = 4;
    const neighborLimit = cpuOracle.neighborLimit;

    let webgpuSupported = false;
    let gpuNeighbors: number[] = [];
    let gpuConeLengthMeters = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "params",
            32,
            new Uint32Array([
              cityCount,
              neighborLimit,
              36,
              0,
              cityCount,
              0,
              0,
              0,
            ]),
          );
          gpu.createStorageBuffer("tileMetrics", cityCount * cityCount * 16);
          const poolHandle = gpu.createStorageBuffer(
            "knnBasePool",
            cityCount * neighborLimit * 4,
          );
          const maxThetaHandle = gpu.createStorageBuffer(
            "maxThetaOut",
            cityCount * 4,
          );

          const wgslManifest: GeneratorManifest = {
            id: "knn-base-wgsl-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule: "src/compute/generators/cone-length-knn-base/index.ts",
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
                name: "params",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 1,
              },
              {
                name: "tileMetrics",
                access: "readwrite",
                format: "u32",
                location: "gpu",
                bindingIndex: 2,
              },
              {
                name: "knnBasePool",
                access: "readwrite",
                format: "i32",
                location: "gpu",
                bindingIndex: 3,
              },
              {
                name: "maxThetaOut",
                access: "readwrite",
                format: "f32",
                location: "gpu",
                bindingIndex: 4,
              },
            ],
            scopes: ["dataset"],
            sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
            numeric: { units: "radians", precision: "f32", tolerance: 1e-5 },
            triggers: ["dataset"],
            validation: [],
          };

          const pass1 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compute_tile_metrics",
          );
          const pass2 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compact_tile_spiral",
          );
          await pass1(cityCount * cityCount);
          await pass2(cityCount);

          const poolBytes = await gpu.readbackInTestMode?.(poolHandle);
          const thetaBytes = await gpu.readbackInTestMode?.(maxThetaHandle);
          if (!poolBytes || !thetaBytes) {
            throw new Error("WebGPU readback failed");
          }
          gpuNeighbors = Array.from(
            new Int32Array(
              poolBytes.buffer,
              poolBytes.byteOffset,
              poolBytes.byteLength / 4,
            ),
          );
          const maxThetas = new Float32Array(
            thetaBytes.buffer,
            thetaBytes.byteOffset,
            thetaBytes.byteLength / 4,
          );
          const maxRad = Math.max(...Array.from(maxThetas));
          gpuConeLengthMeters =
            EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxRad);
        } finally {
          gpu.dispose();
        }
      }
    }

    // Evaluate WebGL2 fragment shader (`webgl2.frag`) via render-to-texture RGBA32F.
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      throw new Error("WebGL2 unavailable");
    }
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
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      cityCount,
      cityCount,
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

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      throw new Error("Failed to allocate WebGL2 shader/program");
    }
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, knnBaseWebGl2Frag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`webgl2.frag compile error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), cityCount);
    gl.uniform1i(gl.getUniformLocation(prog, "u_tileStart"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_maxSectors"), 36);
    gl.viewport(0, 0, cityCount, cityCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(cityCount * cityCount * 4);
    gl.readPixels(0, 0, cityCount, cityCount, gl.RGBA, gl.FLOAT, rgba);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Pair (origin=0, dest=1) is at pixel (x=1, y=0) => offset 4
    const webgl2PairTheta = rgba[4];
    const webgl2PairSector = rgba[5];

    return {
      webgpuSupported,
      cpuNeighbors: Array.from(cpuOracle.neighborIndexes),
      gpuNeighbors,
      cpuConeLengthMeters: cpuOracle.coneLengthMeters,
      gpuConeLengthMeters,
      webgl2PairTheta,
      cpuPairTheta: cpuOracle.neighborDistancesRadians[0],
      webgl2PairSector,
    };
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swWebGl2Smoke: () => Promise<number[]>;
    }
  ).__swWebGl2Smoke = async () => {
    const gpu = createWebGl2Framework("test");
    try {
      gpu.initContext();
      gpu.createStorageBuffer("inBuf", 16, new Float32Array([1, 2, 3, 4]));
      const outHandle = gpu.createStorageBuffer("outBuf", 16);
      const manifest: GeneratorManifest = {
        id: "smoke-scale-webgl2",
        version: "1.0.0",
        kind: "gpu",
        ownerModule: "src/compute/gpuFramework/webgl2/index.ts",
        inputs: [],
        outputs: [],
        dependencies: [],
        bindings: [
          {
            name: "inBuf",
            access: "read",
            format: "f32",
            location: "gpu",
            bindingIndex: 0,
          },
          {
            name: "outBuf",
            access: "write",
            format: "f32",
            location: "gpu",
            bindingIndex: 1,
          },
        ],
        scopes: ["dataset"],
        sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
        numeric: { units: "f32", precision: "f32", tolerance: 0 },
        triggers: ["dataset"],
        validation: [],
      };
      const launch = gpu.compileFromBindingManifest(manifest, {
        vertex: `#version 300 es
          in float a_in;
          out float v_out;
          void main() {
            v_out = a_in * 2.0;
          }`,
        fragment: `#version 300 es
          precision highp float;
          void main() {}`,
        varyings: ["v_out"],
        inputAttribName: "a_in",
      });
      await launch(4);
      if (!gpu.readbackInTestMode) {
        throw new Error("readbackInTestMode unavailable");
      }
      const bytes = await gpu.readbackInTestMode(outHandle);
      const out = new Float32Array(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength / 4,
      );
      return Array.from(out);
    } finally {
      gpu.dispose();
    }
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swKnnBaseShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuNeighbors: number[];
        gpuNeighbors: number[];
        cpuConeLengthMeters: number;
        gpuConeLengthMeters: number;
        webgl2PairTheta: number;
        cpuPairTheta: number;
        webgl2PairSector: number;
      }>;
    }
  ).__swKnnBaseShadersSmoke = async () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad,
      0 * degToRad,
      1 * degToRad,
      0 * degToRad,
      2 * degToRad,
      1.5 * degToRad,
      0 * degToRad,
    ]);
    const matrices64 = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const matrices32 = new Float32Array(matrices64);
    const cpuOracle = computeConeLengthAndKnnBase(matrices64, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });
    const cityCount = 4;
    const neighborLimit = cpuOracle.neighborLimit;

    let webgpuSupported = false;
    let gpuNeighbors: number[] = [];
    let gpuConeLengthMeters = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "params",
            32,
            new Uint32Array([
              cityCount,
              neighborLimit,
              36,
              0,
              cityCount,
              0,
              0,
              0,
            ]),
          );
          gpu.createStorageBuffer("tileMetrics", cityCount * cityCount * 16);
          const poolHandle = gpu.createStorageBuffer(
            "knnBasePool",
            cityCount * neighborLimit * 4,
          );
          const maxThetaHandle = gpu.createStorageBuffer(
            "maxThetaOut",
            cityCount * 4,
          );

          const wgslManifest: GeneratorManifest = {
            id: "knn-base-wgsl-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule: "src/compute/generators/cone-length-knn-base/index.ts",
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
                name: "params",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 1,
              },
              {
                name: "tileMetrics",
                access: "readwrite",
                format: "u32",
                location: "gpu",
                bindingIndex: 2,
              },
              {
                name: "knnBasePool",
                access: "readwrite",
                format: "i32",
                location: "gpu",
                bindingIndex: 3,
              },
              {
                name: "maxThetaOut",
                access: "readwrite",
                format: "f32",
                location: "gpu",
                bindingIndex: 4,
              },
            ],
            scopes: ["dataset"],
            sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
            numeric: { units: "radians", precision: "f32", tolerance: 1e-5 },
            triggers: ["dataset"],
            validation: [],
          };

          const pass1 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compute_tile_metrics",
          );
          const pass2 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compact_tile_spiral",
          );
          await pass1(cityCount * cityCount);
          await pass2(cityCount);

          const poolBytes = await gpu.readbackInTestMode?.(poolHandle);
          const thetaBytes = await gpu.readbackInTestMode?.(maxThetaHandle);
          if (!poolBytes || !thetaBytes) {
            throw new Error("WebGPU readback failed");
          }
          gpuNeighbors = Array.from(
            new Int32Array(
              poolBytes.buffer,
              poolBytes.byteOffset,
              poolBytes.byteLength / 4,
            ),
          );
          const maxThetas = new Float32Array(
            thetaBytes.buffer,
            thetaBytes.byteOffset,
            thetaBytes.byteLength / 4,
          );
          const maxRad = Math.max(...Array.from(maxThetas));
          gpuConeLengthMeters =
            EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxRad);
        } finally {
          gpu.dispose();
        }
      }
    }

    // Evaluate WebGL2 fragment shader (`webgl2.frag`) via render-to-texture RGBA32F.
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      throw new Error("WebGL2 unavailable");
    }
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
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      cityCount,
      cityCount,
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

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      throw new Error("Failed to allocate WebGL2 shader/program");
    }
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, knnBaseWebGl2Frag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`webgl2.frag compile error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), cityCount);
    gl.uniform1i(gl.getUniformLocation(prog, "u_tileStart"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_maxSectors"), 36);
    gl.viewport(0, 0, cityCount, cityCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(cityCount * cityCount * 4);
    gl.readPixels(0, 0, cityCount, cityCount, gl.RGBA, gl.FLOAT, rgba);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Pair (origin=0, dest=1) is at pixel (x=1, y=0) => offset 4
    const webgl2PairTheta = rgba[4];
    const webgl2PairSector = rgba[5];

    return {
      webgpuSupported,
      cpuNeighbors: Array.from(cpuOracle.neighborIndexes),
      gpuNeighbors,
      cpuConeLengthMeters: cpuOracle.coneLengthMeters,
      gpuConeLengthMeters,
      webgl2PairTheta,
      cpuPairTheta: cpuOracle.neighborDistancesRadians[0],
      webgl2PairSector,
    };
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swWebGpuSmoke: (device: GPUDevice) => Promise<number[]>;
    }
  ).__swWebGpuSmoke = async (device: GPUDevice) => {
    const gpu = createWebGpuFramework("test", { device });
    try {
      gpu.createStorageBuffer("inBuf", 16, new Uint32Array([5, 10, 15, 20]));
      const outHandle = gpu.createStorageBuffer("outBuf", 16);
      const manifest: GeneratorManifest = {
        id: "smoke-scale",
        version: "1.0.0",
        kind: "gpu",
        ownerModule: "src/compute/gpuFramework/webgpu/index.ts",
        inputs: [],
        outputs: [],
        dependencies: [],
        bindings: [
          {
            name: "inBuf",
            access: "read",
            format: "u32",
            location: "gpu",
            bindingIndex: 0,
          },
          {
            name: "outBuf",
            access: "write",
            format: "u32",
            location: "gpu",
            bindingIndex: 1,
          },
        ],
        scopes: ["dataset"],
        sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
        numeric: { units: "u32", precision: "f32", tolerance: 0 },
        triggers: ["dataset"],
        validation: [],
      };
      const wgsl = `
        @group(0) @binding(0) var<storage, read> inBuf : array<u32>;
        @group(0) @binding(1) var<storage, read_write> outBuf : array<u32>;
        @compute @workgroup_size(64)
        fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
          if (gid.x < 4u) {
            outBuf[gid.x] = inBuf[gid.x] * 2u;
          }
        }
      `;
      const launch = gpu.compileFromBindingManifest(manifest, wgsl);
      await launch(4);
      if (!gpu.readbackInTestMode) {
        throw new Error("readbackInTestMode unavailable");
      }
      const bytes = await gpu.readbackInTestMode(outHandle);
      const out = new Uint32Array(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength / 4,
      );
      return Array.from(out);
    } finally {
      gpu.dispose();
    }
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swKnnBaseShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuNeighbors: number[];
        gpuNeighbors: number[];
        cpuConeLengthMeters: number;
        gpuConeLengthMeters: number;
        webgl2PairTheta: number;
        cpuPairTheta: number;
        webgl2PairSector: number;
      }>;
    }
  ).__swKnnBaseShadersSmoke = async () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad,
      0 * degToRad,
      1 * degToRad,
      0 * degToRad,
      2 * degToRad,
      1.5 * degToRad,
      0 * degToRad,
    ]);
    const matrices64 = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const matrices32 = new Float32Array(matrices64);
    const cpuOracle = computeConeLengthAndKnnBase(matrices64, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });
    const cityCount = 4;
    const neighborLimit = cpuOracle.neighborLimit;

    let webgpuSupported = false;
    let gpuNeighbors: number[] = [];
    let gpuConeLengthMeters = 0;

    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "params",
            32,
            new Uint32Array([
              cityCount,
              neighborLimit,
              36,
              0,
              cityCount,
              0,
              0,
              0,
            ]),
          );
          gpu.createStorageBuffer("tileMetrics", cityCount * cityCount * 16);
          const poolHandle = gpu.createStorageBuffer(
            "knnBasePool",
            cityCount * neighborLimit * 4,
          );
          const maxThetaHandle = gpu.createStorageBuffer(
            "maxThetaOut",
            cityCount * 4,
          );

          const wgslManifest: GeneratorManifest = {
            id: "knn-base-wgsl-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule: "src/compute/generators/cone-length-knn-base/index.ts",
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
                name: "params",
                access: "read",
                format: "u32",
                location: "gpu",
                bindingIndex: 1,
              },
              {
                name: "tileMetrics",
                access: "readwrite",
                format: "u32",
                location: "gpu",
                bindingIndex: 2,
              },
              {
                name: "knnBasePool",
                access: "readwrite",
                format: "i32",
                location: "gpu",
                bindingIndex: 3,
              },
              {
                name: "maxThetaOut",
                access: "readwrite",
                format: "f32",
                location: "gpu",
                bindingIndex: 4,
              },
            ],
            scopes: ["dataset"],
            sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
            numeric: { units: "radians", precision: "f32", tolerance: 1e-5 },
            triggers: ["dataset"],
            validation: [],
          };

          const pass1 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compute_tile_metrics",
          );
          const pass2 = gpu.compileFromBindingManifest(
            wgslManifest,
            knnBaseWebGpuWgsl,
            "compact_tile_spiral",
          );
          await pass1(cityCount * cityCount);
          await pass2(cityCount);

          const poolBytes = await gpu.readbackInTestMode?.(poolHandle);
          const thetaBytes = await gpu.readbackInTestMode?.(maxThetaHandle);
          if (!poolBytes || !thetaBytes) {
            throw new Error("WebGPU readback failed");
          }
          gpuNeighbors = Array.from(
            new Int32Array(
              poolBytes.buffer,
              poolBytes.byteOffset,
              poolBytes.byteLength / 4,
            ),
          );
          const maxThetas = new Float32Array(
            thetaBytes.buffer,
            thetaBytes.byteOffset,
            thetaBytes.byteLength / 4,
          );
          const maxRad = Math.max(...Array.from(maxThetas));
          gpuConeLengthMeters =
            EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxRad);
        } finally {
          gpu.dispose();
        }
      }
    }

    // Evaluate WebGL2 fragment shader (`webgl2.frag`) via render-to-texture RGBA32F.
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      throw new Error("WebGL2 unavailable");
    }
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
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      cityCount,
      cityCount,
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

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      throw new Error("Failed to allocate WebGL2 shader/program");
    }
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, knnBaseWebGl2Frag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`webgl2.frag compile error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), cityCount);
    gl.uniform1i(gl.getUniformLocation(prog, "u_tileStart"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_maxSectors"), 36);
    gl.viewport(0, 0, cityCount, cityCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(cityCount * cityCount * 4);
    gl.readPixels(0, 0, cityCount, cityCount, gl.RGBA, gl.FLOAT, rgba);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Pair (origin=0, dest=1) is at pixel (x=1, y=0) => offset 4
    const webgl2PairTheta = rgba[4];
    const webgl2PairSector = rgba[5];

    return {
      webgpuSupported,
      cpuNeighbors: Array.from(cpuOracle.neighborIndexes),
      gpuNeighbors,
      cpuConeLengthMeters: cpuOracle.coneLengthMeters,
      gpuConeLengthMeters,
      webgl2PairTheta,
      cpuPairTheta: cpuOracle.neighborDistancesRadians[0],
      webgl2PairSector,
    };
  };
  (
    window as unknown as {
      __swConeExhaustiveSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuHit0: number;
        gpuHit0: number;
        gpuMiss6: number;
      }>;
    }
  ).__swConeExhaustiveSmoke = async () => {
    const degToRad = Math.PI / 180;
    const matrices64 = buildStaticCityMatrices(
      new Float32Array([0, 0, 0, 1 * degToRad]),
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(matrices64);
    const raw = computeRawCones({
      cityCount: 2,
      cityNedToEcef: matrices64,
      annualGlobals: new Float32Array([20, 10, 0.5, 0]),
      modeAlpha: new Float32Array([0.5]),
      modeCount: 1,
      yearIndex: 0,
      year: 1950,
      edgeRangesByCity: new Uint32Array([0, 0, 0, 0]),
      terrestrialModeDenseIndexes: new Uint32Array(0),
      terrestrialYearBegin: new Int32Array(0),
      terrestrialYearEnd: new Int32Array(0),
      terrestrialAzimuthRadians: new Float32Array(0),
      coneLengthMeters: 300_000,
      attenuationRadians: 0.5,
      azimuthSampleCount: 12,
    });
    const knn = new Int32Array([1, 0]);
    const cpuOracle = computeConeIntersectionsExhaustive({
      cityCount: 2,
      cityNedToEcef: matrices64,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knn,
      neighborLimit: 1,
      kSelectedNeighbor: 1,
      azimuthSampleCount: 12,
    });

    let webgpuSupported = false;
    let gpuHit0 = 0;
    let gpuMiss6 = 0;
    if ("gpu" in navigator) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const device = await adapter.requestDevice();
        const gpu = createWebGpuFramework("test", { device });
        try {
          gpu.createStorageBuffer(
            "cityMatrices",
            matrices32.byteLength,
            matrices32,
          );
          gpu.createStorageBuffer(
            "rawConeRimEcef",
            raw.rawConeRimEcef.byteLength,
            raw.rawConeRimEcef,
          );
          gpu.createStorageBuffer("knnSelectedBySector", knn.byteLength, knn);
          const outHandle = gpu.createStorageBuffer("tConesMeters", 2 * 12 * 4);
          const manifest: GeneratorManifest = {
            id: "cone-exhaustive-eval",
            version: "1.0.0",
            kind: "gpu",
            ownerModule:
              "src/compute/generators/cone-intersections-exhaustive/index.ts",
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
            numeric: { units: "meters", precision: "f32", tolerance: 1e-4 },
            triggers: ["rawConeRimEcef"],
            validation: [],
          };
          device.pushErrorScope("validation");
          const launch = gpu.compileFromBindingManifest(
            manifest,
            coneExhaustiveWgsl,
          );
          await launch(2 * 12);
          const err = await device.popErrorScope();
          if (err) throw new Error(`WebGPU validation error: ${err.message}`);
          const bytes = await gpu.readbackInTestMode?.(outHandle);
          if (!bytes) throw new Error("Readback failed");
          const f32 = new Float32Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength / 4,
          );
          gpuHit0 = f32[0];
          gpuMiss6 = f32[6];
        } finally {
          gpu.dispose();
        }
      }
    }

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
  (
    window as unknown as {
      __swDatasetSmoke: () => Promise<{
        firstCityCode: number;
        phases: string[];
      }>;
    }
  ).__swDatasetSmoke = async () => {
    const phases: string[] = [];
    const worker = new Worker(new URL("./dataset.worker.ts", import.meta.url), {
      type: "module",
    });
    const client = createBrowserWorkerDatasetClient(worker, (phase) => {
      phases.push(phase);
    });
    const controller = createDatasetController({ client });

    try {
      const result = await controller.loadDataset({
        csvFiles: [
          {
            name: "cities.csv",
            content:
              "cityCode,cityName,latitude,longitude\n20,Lyon,45.76,4.83\n10,Paris,48.85,2.35\n",
          },
          {
            name: "modes.csv",
            content: "name,code,terrestrial\nRoad,1,1\n",
          },
          {
            name: "speeds.csv",
            content: "year,transportModeCode,speedKPH\n1950,1,40\n",
          },
          {
            name: "network.csv",
            content:
              "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,10,20,1\n",
          },
        ],
      });
      return {
        firstCityCode: result.prepared.cityCodes[0],
        phases,
      };
    } finally {
      controller.dispose();
    }
  };

  const benchPort = new URLSearchParams(window.location.search).get(
    "benchPort",
  );
  if (benchPort) {
    void (async () => {
      const w = window as unknown as {
        __swConeParityBenchSmoke: () => Promise<unknown>;
        __swParity20Smoke: () => Promise<unknown>;
        __swPerf5000Smoke: () => Promise<unknown>;
      };
      const b3 = await w.__swConeParityBenchSmoke();
      const b1 = await w.__swParity20Smoke();
      const b2 = await w.__swPerf5000Smoke();
      await fetch(`http://127.0.0.1:${benchPort}/bench-result`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          userAgent: navigator.userAgent,
          timestamp: new Date().toISOString(),
          b3ConeParityBench: b3,
          b1Parity20: b1,
          b2Perf5000: b2,
        }),
      });
    })();
  }
}
