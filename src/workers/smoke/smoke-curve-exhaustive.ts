/**
 * @module src/workers/smoke/smoke-curve-exhaustive
 * Browser smoke hooks for curve-height-precompute and cone-intersections-exhaustive shaders.
 */

import { computeConeIntersectionsExhaustive } from "../../compute/generators/cone-intersections-exhaustive/generator.js";
import coneExhaustiveWgsl from "../../compute/generators/cone-intersections-exhaustive/shaders/webgpu.wgsl?raw";
import { computeCurveBaseControls } from "../../compute/generators/curve-base-controls/generator.js";
import { computeCurveHeightPrecompute } from "../../compute/generators/curve-height-precompute/generator.js";
import curveHeightFrag from "../../compute/generators/curve-height-precompute/shaders/webgl2.frag?raw";
import curveHeightWgsl from "../../compute/generators/curve-height-precompute/shaders/webgpu.wgsl?raw";
import { buildEdgeTransportAtlas } from "../../compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../../compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../../compute/generators/speed-alpha-table/generator.js";
import { buildStaticCityMatrices } from "../../compute/generators/static-city-matrices/generator.js";
import {
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../compute/gpuFramework/shared-gpu-runner.js";
import { createWebGpuFramework } from "../../compute/gpuFramework/webgpu/index.js";
import {
  EARTH_RADIUS_METERS,
  type GeneratorManifest,
} from "../../contracts/index.js";

export function installCurveAndExhaustiveSmoke(): void {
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

    const device = await resolveSharedWebGpuDevice();
    if (device) {
      webgpuSupported = true;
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

    // Evaluate WebGL2 fragment shader (`webgl2.frag`)
    const gl = resolveSharedWebGl2Context();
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

    return {
      webgpuSupported,
      cpuHit0: cpuOracle.tConesMeters[0],
      gpuHit0,
      gpuMiss6,
    };
  };
}
