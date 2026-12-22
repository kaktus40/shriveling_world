/**
 * @module src/workers/smoke-hook
 * Test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`) wiring the
 * module Worker `dataset.worker.ts` for Playwright E2E verification.
 */

import { computeConeLengthAndKnnBase } from "../compute/generators/cone-length-knn-base/generator.js";
import knnBaseWebGl2Frag from "../compute/generators/cone-length-knn-base/shaders/webgl2.frag?raw";
import knnBaseWebGpuWgsl from "../compute/generators/cone-length-knn-base/shaders/webgpu.wgsl?raw";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../compute/generators/static-city-matrices/generator.js";
import { createWebGl2Framework } from "../compute/gpuFramework/webgl2/index.js";
import { createWebGpuFramework } from "../compute/gpuFramework/webgpu/index.js";
import type { GeneratorManifest } from "../contracts/index.js";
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
}
