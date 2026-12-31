/**
 * @module src/workers/smoke/smoke-tpays
 * Browser smoke hook for border-raycast-tpays WGSL/GLSL parity.
 */

import { computeBorderRaycastTpays } from "../../compute/generators/border-raycast-tpays/generator.js";
import tpaysWebGl2Frag from "../../compute/generators/border-raycast-tpays/shaders/webgl2.frag?raw";
import tpaysWebGpuWgsl from "../../compute/generators/border-raycast-tpays/shaders/webgpu.wgsl?raw";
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
import { buildContourNVectors } from "../../geometry/spherical.js";

export function installTpaysSmoke(): void {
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
          "cityContourIndex",
          cityContourIndex.byteLength,
          cityContourIndex,
        );
        gpu.createStorageBuffer("contourPoints", ptsVec4.byteLength, ptsVec4);
        gpu.createStorageBuffer("contourMeta", metaU32.byteLength, metaU32);
        const outHandle = gpu.createStorageBuffer("tPaysRadians", 2 * 360 * 4);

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
}
